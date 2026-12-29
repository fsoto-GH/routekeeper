"""Match a cleaned ride onto a route with a hidden Markov model.

The route is the only "road".  Each rider point is either ON the route at some
position, or OFF the route; an OFF state remembers the route position where the
rider left (its anchor), so a rejoin must be forward of it.

* Start anywhere: the first point may match any nearby route position.
* Loops (start and end close together): distance along the route wraps.
* Reverse: the match runs on the route and on the reversed route, and the
  direction with the higher likelihood wins.
* Overlapping roads (out-and-back, figure-eights): the forward-progress
  transition keeps the match on the right pass.

Scores are log-likelihoods (larger is better); a Viterbi pass with a beam on
the OFF states keeps it linear in the number of rider points.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

import numpy as np
from scipy.spatial import cKDTree

from .clean import CleanRide
from .core import LocalProjection, cumulative, resample

ON, OFF = 0, 1
NEG = -np.inf


@dataclass
class MatchOptions:
    route_spacing_m: float = 10.0
    sigma_m: float = 10.0             # GPS noise for the ON emission
    candidate_radius_m: float = 50.0  # route states considered for a point
    max_candidates: int = 32
    off_threshold_m: float = 30.0     # beyond this, OFF explains a point better
    beta_m: float = 15.0              # tolerance on along-route vs rider distance
    back_tol_m: float = 30.0          # allowed backwards slip while ON
    rejoin_back_tol_m: float = 150.0  # allowed backwards rejoin after OFF
    leave_cost: float = 5.0
    join_cost: float = 5.0
    off_beam: int = 12                # OFF anchors kept per step
    loop_close_m: float = 500.0       # start/end this close = loop route


@dataclass
class PreparedRoute:
    """A route resampled into evenly spaced HMM states, in local metres."""

    proj: LocalProjection
    xy: np.ndarray          # (n, 2) states
    along: np.ndarray       # (n,) distance of each state from the start
    length: float
    loop: bool
    reversed: bool
    tree: cKDTree = field(repr=False)
    orig_xy: np.ndarray = field(repr=False)     # original vertices, original order
    orig_along: np.ndarray = field(repr=False)

    def to_original_along(self, along):
        """Convert a distance along this (possibly reversed) route to the original direction."""
        along = np.asarray(along, dtype=float)
        return self.length - along if self.reversed else along

    def advance(self, i, j) -> np.ndarray:
        """Distance along the route from state(s) i to state(s) j (wraps on loops)."""
        a = self.along[j] - self.along[i]
        if self.loop:
            a = np.mod(a, self.length)
            a = np.where(a > self.length - 200.0, a - self.length, a)
        return a


def prepare_route(lats, lons, options: Optional[MatchOptions] = None, proj: Optional[LocalProjection] = None,
                  reverse: bool = False) -> PreparedRoute:
    opt = options or MatchOptions()
    lats = np.asarray(lats, dtype=float)
    lons = np.asarray(lons, dtype=float)
    proj = proj or LocalProjection.around(lats, lons)
    orig_xy = proj.to_xy(lats, lons)
    orig_along = cumulative(orig_xy)
    xy, along = resample(orig_xy, opt.route_spacing_m)
    length = float(along[-1])
    loop = bool(np.hypot(*(orig_xy[0] - orig_xy[-1])) <= opt.loop_close_m) and length > 4 * opt.loop_close_m
    if reverse:
        xy = xy[::-1].copy()
        along = length - along[::-1]
    return PreparedRoute(proj, xy, along, length, loop, reverse, cKDTree(xy), orig_xy, orig_along)


@dataclass
class MatchedSegment:
    latlon: np.ndarray   # (n, 2) rider points
    xy: np.ndarray       # (n, 2) rider points in route metres
    kind: np.ndarray     # (n,) ON / OFF
    idx: np.ndarray      # (n,) route state (ON) or anchor (OFF, -1 if none)
    dist: np.ndarray     # (n,) distance to the nearest route state


@dataclass
class MatchResult:
    route: PreparedRoute
    segments: list[MatchedSegment]
    loglik: float

    @property
    def reversed(self) -> bool:
        return self.route.reversed

    @property
    def loop(self) -> bool:
        return self.route.loop


@dataclass
class _Step:
    kind: np.ndarray
    idx: np.ndarray
    score: Optional[np.ndarray]
    offd: Optional[np.ndarray]
    back: np.ndarray


# A long skipped part must not cost more than leaving the rest of the ride unmatched.
MOST_COST = 100.0


def _viterbi(route: PreparedRoute, ride: CleanRide, opt: MatchOptions) -> MatchResult:
    seg_xy = [route.proj.to_xy(s[:, 0], s[:, 1]) for s in ride.segments]
    all_xy = np.vstack(seg_xy)
    breaks = np.zeros(len(all_xy), dtype=bool)
    starts = np.cumsum([0] + [len(s) for s in seg_xy[:-1]])
    breaks[starts[1:]] = True

    k = min(opt.max_candidates, len(route.xy))
    dists, cands = route.tree.query(all_xy, k=k, distance_upper_bound=opt.candidate_radius_m)
    dists = np.atleast_2d(dists).reshape(len(all_xy), k)
    cands = np.atleast_2d(cands).reshape(len(all_xy), k)
    nearest = route.tree.query(all_xy, k=1)[0]

    step_r = np.concatenate([[0.0], np.hypot(*np.diff(all_xy, axis=0).T)])
    s2 = 2 * opt.sigma_m**2
    e_off = -(opt.off_threshold_m**2) / s2

    def emissions(t):
        ok = np.isfinite(dists[t])
        return cands[t][ok].astype(np.int64), -(dists[t][ok] ** 2) / s2

    steps: list[_Step] = []
    loglik = 0.0

    # Initial step: any nearby route position (start anywhere), or unanchored OFF.
    c, e = emissions(0)
    kind = np.concatenate([np.full(len(c), ON, np.int8), [OFF]]).astype(np.int8)
    idx = np.concatenate([c, [-1]])
    score = np.concatenate([e, [e_off]])
    steps.append(_Step(kind, idx, score, np.zeros(len(idx)), np.full(len(idx), -1)))

    for t in range(1, len(all_xy)):
        prev = steps[-1]
        r = step_r[t]
        brk = breaks[t]
        c, e = emissions(t)
        m, n = len(prev.idx), len(c)

        # ── transitions into ON candidates ──
        trans = np.full((m, n), NEG)
        if n:
            on_p = np.flatnonzero(prev.kind == ON)
            if len(on_p):
                a = route.advance(prev.idx[on_p][:, None], c[None, :])
                if brk:
                    # Unknown riding during the gap: route progress must be at
                    # least the straight-line jump; prefer the nearest such.
                    cost = -np.maximum(0.0, r - a) / opt.beta_m - a / 1e5
                else:
                    cost = -np.minimum(np.abs(a - r) / opt.beta_m, MOST_COST)
                cost[a < -opt.back_tol_m] = NEG
                trans[on_p] = cost
            off_p = np.flatnonzero((prev.kind == OFF) & (prev.idx >= 0))
            if len(off_p):
                a = route.advance(prev.idx[off_p][:, None], c[None, :])
                offd = prev.offd[off_p][:, None] + r
                cost = -opt.join_cost - np.minimum(np.maximum(0.0, a - 2 * offd - 200.0) / opt.beta_m, MOST_COST)
                cost[a < -opt.rejoin_back_tol_m] = NEG
                trans[off_p] = cost
            free_p = np.flatnonzero((prev.kind == OFF) & (prev.idx < 0))
            if len(free_p):
                trans[free_p] = -opt.join_cost
            tot = prev.score[:, None] + trans
            on_back = np.argmax(tot, axis=0)
            on_score = tot[on_back, np.arange(n)] + e
        else:
            on_back = np.zeros(0, dtype=np.int64)
            on_score = np.zeros(0)

        # ── transitions into OFF (keyed by anchor) ──
        off_src = np.arange(m)
        off_anchor = prev.idx.copy()
        off_score = prev.score - np.where(prev.kind == ON, opt.leave_cost, 0.0)
        off_offd = np.where(prev.kind == ON, r, prev.offd + r)
        order = np.lexsort((-off_score, off_anchor))
        first = np.ones(len(order), dtype=bool)
        first[1:] = off_anchor[order][1:] != off_anchor[order][:-1]
        best = order[first]
        best = best[np.argsort(-off_score[best])][: opt.off_beam]
        best = best[np.isfinite(off_score[best])]

        kind = np.concatenate([np.full(n, ON, np.int8), np.full(len(best), OFF, np.int8)])
        idx = np.concatenate([c, off_anchor[best]])
        score = np.concatenate([on_score, off_score[best] + e_off])
        offd = np.concatenate([np.zeros(n), off_offd[best]])
        back = np.concatenate([on_back, off_src[best]])

        top = np.max(score)
        if not np.isfinite(top):
            raise RuntimeError("route matching lost every state")
        loglik += top
        steps.append(_Step(kind, idx, score - top, offd, back))
        prev.score = prev.offd = None  # only the way back is needed from here on

    # ── backtrack ──
    T = len(steps)
    out_kind = np.zeros(T, np.int8)
    out_idx = np.zeros(T, np.int64)
    s = int(np.argmax(steps[-1].score))
    loglik += float(steps[-1].score[s])
    for t in range(T - 1, -1, -1):
        out_kind[t] = steps[t].kind[s]
        out_idx[t] = steps[t].idx[s]
        s = int(steps[t].back[s])

    segments = []
    for i, (lo, xy) in enumerate(zip(starts, seg_xy)):
        hi = lo + len(xy)
        segments.append(MatchedSegment(ride.segments[i], xy, out_kind[lo:hi], out_idx[lo:hi], nearest[lo:hi]))
    return MatchResult(route, segments, float(loglik))


# Finding the direction from samples of the ride.
SAMPLES, SAMPLE_POINTS = 8, 120
CLEAR = 60.0  # a sample's log-likelihood difference that leaves no doubt
EVEN = 10.0   # less than this between the two directions is noise


def _direction(fwd: PreparedRoute, rev: PreparedRoute, ride: CleanRide, opt: MatchOptions) -> Optional[bool]:
    """True if the ride is in the route's direction, False if in reverse, None if that takes the whole ride to tell.

    Matches short pieces spread over the ride both ways.  A piece on a road the
    route uses in both directions fits both ways, so it says nothing.
    """
    if ride.n_points < 3 * SAMPLES * SAMPLE_POINTS:
        return None  # sampling would save little
    starts = np.cumsum([0] + [len(s) for s in ride.segments])
    votes = []
    for at in np.linspace(0, ride.n_points - SAMPLE_POINTS, SAMPLES).astype(int):
        k = int(np.searchsorted(starts, at, side="right")) - 1
        piece = ride.segments[k][at - starts[k] :][:SAMPLE_POINTS]
        if len(piece) < 2:
            continue
        one = CleanRide([piece])
        diff = _viterbi(fwd, one, opt).loglik - _viterbi(rev, one, opt).loglik
        if abs(diff) >= CLEAR:
            votes.append(diff > 0)
    # Most of the ride has to speak, and with one voice.
    return votes[0] if len(votes) > SAMPLES / 2 and len(set(votes)) == 1 else None


def match_ride(route_lats, route_lons, ride: CleanRide, options: Optional[MatchOptions] = None) -> MatchResult:
    """Match a ride onto a route in the direction it was ridden: the one that fits better."""
    if not ride.segments:
        raise ValueError("ride has no usable points")
    opt = options or MatchOptions()
    fwd = prepare_route(route_lats, route_lons, opt)
    rev = prepare_route(route_lats, route_lons, opt, proj=fwd.proj, reverse=True)
    forward = _direction(fwd, rev, ride, opt)
    if forward is not None:
        return _viterbi(fwd if forward else rev, ride, opt)
    a = _viterbi(fwd, ride, opt)
    b = _viterbi(rev, ride, opt)
    # There and back on one road fits both ways, and then nearly everyone rode it in the route's direction.
    return a if a.loglik >= b.loglik - EVEN else b
