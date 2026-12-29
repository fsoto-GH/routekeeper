"""Turn a route match into a list of deviations for the RBA to review.

Kinds:
  detour   - part of the route was not ridden, and the rider took another way
             (or none: a skipped out-and-back leg has almost no rider distance)
  spur     - left and came back to about the same place (store, hotel, or an
             extra leg ridden on purpose)
  controle - an excursion that stays close to a controle (riders go into the shop)
  gap      - part of the route with no rider data (device off, file split,
             a permanent started part-way along a point-to-point route)

Every kind except gap has a rider path, so the user can choose to use it.  The
kind is only a guess at which ones are meant as route changes.

All distances in the output are along the route in its original direction.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional, Sequence

import numpy as np
from scipy.spatial import cKDTree

from .core import WOBBLE_M, simplify
from .match import ON, OFF, MatchResult, PreparedRoute


@dataclass
class DeviationOptions:
    min_deviation_m: float = 200.0  # shorter rider excursions are ignored
    spur_m: float = 100.0           # rejoin within this route distance = spur
    controle_radius_m: float = 300.0
    min_gap_m: float = 200.0


@dataclass
class Deviation:
    number: int
    kind: str                       # detour | spur | controle | gap
    route_from_m: float
    route_to_m: float
    route_len_m: float
    rider_len_m: float
    max_sep_m: float
    rider_latlon: list[list[float]] = field(default_factory=list)  # original direction
    crosses_start: bool = False     # loop deviation spanning the start/finish
    incomplete: bool = False        # rider data is missing somewhere along it

    @property
    def delta_m(self) -> float:
        return self.rider_len_m - self.route_len_m


@dataclass
class Analysis:
    direction: str                  # forward | reverse
    loop: bool
    route_length_m: float
    start_offset_m: Optional[float]
    coverage_pct: float
    deviations: list[Deviation]
    stats: dict = field(default_factory=dict)


_CONTROLE_RE = re.compile(r"\bcontr[oô]le?s?\b", re.IGNORECASE)


def controle_points(route_json: dict) -> np.ndarray:
    """Lat/lon of controles in a RwGPS route: control POIs and cues, plus start and finish."""
    pts: list[tuple[float, float]] = []
    for poi in route_json.get("points_of_interest") or []:
        label = " ".join(str(poi.get(k) or "") for k in ("type", "type_name", "poi_type_name", "name"))
        if _CONTROLE_RE.search(label) and poi.get("lat") is not None and poi.get("lng") is not None:
            pts.append((float(poi["lat"]), float(poi["lng"])))
    for cue in route_json.get("course_points") or []:
        label = " ".join(str(cue.get(k) or "") for k in ("t", "n", "description"))
        if _CONTROLE_RE.search(label) and cue.get("y") is not None and cue.get("x") is not None:
            pts.append((float(cue["y"]), float(cue["x"])))
    track = route_json.get("track_points") or []
    if track:
        pts.append((float(track[0]["y"]), float(track[0]["x"])))
        pts.append((float(track[-1]["y"]), float(track[-1]["x"])))
    return np.array(pts, dtype=float).reshape(-1, 2)


AT_END_M = 50.0


def _pin_ends(route, xy: np.ndarray, kind: np.ndarray, idx: np.ndarray, steps: np.ndarray):
    """A ride that begins at the start of the route but on another road is on the route there, and so is
    one that reaches the finish by another road. Otherwise that riding has nothing to be compared with."""
    on = np.flatnonzero(kind == ON)
    if not len(on):
        return kind, idx
    kind, idx, last = kind.copy(), idx.copy(), len(route.xy) - 1
    first, final = int(on[0]), int(on[-1])
    # On a loop it can also have joined just before the start, which is not a way around all of it.
    fits = lambda a, b, ridden: 0 <= float(route.advance(a, b)) <= 3 * ridden + 500.0
    if first > 0 and np.hypot(*(xy[0] - route.xy[0])) <= AT_END_M and fits(0, int(idx[first]), float(steps[1 : first + 1].sum())):
        kind[0], idx[0] = ON, 0
    if final < len(kind) - 1 and np.hypot(*(xy[-1] - route.xy[last])) <= AT_END_M and fits(int(idx[final]), last, float(steps[final + 1 :].sum())):
        kind[-1], idx[-1] = ON, last
    return kind, idx


def _runs(mask: np.ndarray) -> list[tuple[int, int]]:
    """[start, end) index pairs of True runs."""
    if not len(mask):
        return []
    m = np.concatenate([[False], mask, [False]]).astype(np.int8)
    d = np.diff(m)
    return list(zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1)))


def _smoothed_length(xy: np.ndarray, window: int = 5) -> float:
    """Path length after a moving average, so GPS jitter does not inflate it."""
    if len(xy) <= 2:
        return float(np.hypot(*np.diff(xy, axis=0).T).sum()) if len(xy) == 2 else 0.0
    w = min(window, len(xy) - (1 - len(xy) % 2))
    if w >= 3:
        pad = w // 2
        padded = np.vstack([np.repeat(xy[:1], pad, 0), xy, np.repeat(xy[-1:], pad, 0)])
        kernel = np.ones(w) / w
        sm = np.column_stack([np.convolve(padded[:, i], kernel, mode="valid") for i in range(2)])
        sm[0], sm[-1] = xy[0], xy[-1]
    else:
        sm = xy
    return float(np.hypot(*np.diff(sm, axis=0).T).sum())


JOINED_M = 12.0      # this close to the route is on the same road
BESIDE_M = 1000.0    # how far to look for that
SETTLE_M = 120.0     # and how much further for a better place, such as past a corner that was cut
SETTLED_M = 5.0      # a place this little closer is not better


def _to_joins(dist: np.ndarray, steps: np.ndarray, breaks: np.ndarray, on: np.ndarray, s: int, e: int) -> tuple[int, int]:
    """Points s..e-1 are off the route. Widen that to where the ride really leaves and joins it.

    The match is on the route again within about 30 m, which a bike path beside the road is long before the
    two meet. A change that ended there would jump across the road."""
    def join(at: int, way: int) -> int:
        if dist[at] <= JOINED_M:
            return at  # moving a good end would only cost the route its cues there
        found, i, gone, limit, near = [at], at, 0.0, BESIDE_M, False
        while 0 <= i + way < len(dist):
            step = i + 1 if way > 0 else i  # the one between i and the next point
            gone += float(steps[step])
            if breaks[step] or gone > limit:
                break
            i += way
            if on[i]:
                found.append(i)
                if not near and dist[i] <= JOINED_M:
                    near, limit = True, gone + SETTLE_M
        closest = min(float(dist[k]) for k in found)
        if closest > max(JOINED_M, dist[at] / 2):
            return at  # it stays beside the route
        return next(k for k in found if dist[k] <= closest + SETTLED_M)
    return join(s - 1, -1) + 1, join(e, 1)


def _mark(cover: np.ndarray, i: int, j: int, route: PreparedRoute) -> None:
    """Mark route states between i and j, wrapping past the start of a loop.

    GPS wobble can put j slightly behind i.  On a loop that must not be read as
    a full lap, so the direction comes from the signed advance.
    """
    if route.advance(i, j) < 0:
        i, j = j, i
    if j >= i:
        cover[i : j + 1] = True
    else:  # a loop, crossing the start/finish
        cover[i:] = True
        cover[: j + 1] = True


def analyse(match: MatchResult, controles: Optional[Sequence[Sequence[float]]] = None,
            options: Optional[DeviationOptions] = None) -> Analysis:
    opt = options or DeviationOptions()
    route = match.route
    n_states = len(route.xy)
    covered = np.zeros(n_states, dtype=bool)
    skipped = np.zeros(n_states, dtype=bool)
    spacing = route.length / max(n_states - 1, 1)

    ctrl_tree = None
    if controles is not None and len(controles):
        c = np.asarray(controles, dtype=float).reshape(-1, 2)
        ctrl_tree = cKDTree(route.proj.to_xy(c[:, 0], c[:, 1]))

    raw: list[dict] = []
    unmatched_m = 0.0
    first_on_along: Optional[float] = None

    # Work on the whole ride at once, so a detour that spans missing data is still one detour.
    if match.segments:
        kind = np.concatenate([s.kind for s in match.segments])
        idx = np.concatenate([s.idx for s in match.segments])
        xy = np.vstack([s.xy for s in match.segments])
        latlon = np.vstack([s.latlon for s in match.segments])
        dist = np.concatenate([s.dist for s in match.segments])
        breaks = np.zeros(len(kind), dtype=bool)  # True = data missing just before this point
        breaks[np.cumsum([len(s.kind) for s in match.segments])[:-1]] = True

        steps = np.concatenate([[0.0], np.hypot(*np.diff(xy, axis=0).T)])
        kind, idx = _pin_ends(route, xy, kind, idx, steps)
        on = np.flatnonzero(kind == ON)
        if len(on):
            first_on_along = float(route.along[idx[on[0]]])

        def add(k: str, s: int, e: int, rider_len: float, advance: float) -> None:
            """Points s..e-1 are off the route (none when s == e)."""
            raw.append(dict(
                kind=k,
                from_a=float(route.along[int(idx[s - 1])]),
                route_len=max(advance, 0.0),
                rider_len=rider_len,
                max_sep=float(dist[s:e].max()) if e > s else 0.0,
                latlon=latlon[s - 1 : e + 1],
                incomplete=bool(breaks[s : e + 1].any()),
            ))

        # Coverage from consecutive ON points.  A jump ahead that the rider did
        # not ride is a skipped part of the route, such as an out-and-back leg.
        for a, b in zip(on[:-1], on[1:]):
            if b == a + 1 and not breaks[b]:
                i, j = int(idx[a]), int(idx[b])
                advance = float(route.advance(i, j))
                if advance - steps[b] >= opt.min_deviation_m:
                    _mark(skipped, i, j, route)
                    add("detour", int(b), int(b), float(steps[b]), advance)
                else:
                    _mark(covered, i, j, route)

        # Two changes with only riding beside the route in between become one.
        off = kind == OFF
        for s, e in _runs(off):
            if s > 0 and e < len(kind) and float(route.advance(int(idx[s - 1]), int(idx[e]))) >= opt.spur_m:
                if max(float(steps[s : e + 1].sum()), float(route.advance(int(idx[s - 1]), int(idx[e])))) >= opt.min_deviation_m:
                    s, e = _to_joins(dist, steps, breaks, kind == ON, s, e)
                    off[s:e] = True

        for s, e in _runs(off):
            if s == 0 or e == len(kind):
                unmatched_m += float(steps[s + 1 : e].sum()) if e > s + 1 else 0.0
                continue
            leave, rejoin = int(idx[s - 1]), int(idx[e])
            path = xy[s - 1 : e + 1]
            rider_len = _smoothed_length(path)
            advance = float(route.advance(leave, rejoin))
            if rider_len < opt.min_deviation_m and advance - rider_len < opt.min_deviation_m:
                _mark(covered, leave, rejoin, route)
                continue
            # The whole excursion must stay near the controle.  One that only
            # reaches it by another road is a detour or a spur.
            at_ctrl = ctrl_tree is not None and advance < 2 * opt.controle_radius_m and bool(
                (ctrl_tree.query(path, k=1)[0] <= opt.controle_radius_m).all()
            )
            if at_ctrl:
                k = "controle"
            elif advance < opt.spur_m:
                k = "spur"
            else:
                k = "detour"
            _mark(skipped if advance >= opt.spur_m else covered, leave, rejoin, route)
            # Report the length a copy of the route would get (see web/copy.py).
            steady = path[simplify(path, WOBBLE_M)]
            add(k, int(s), int(e), float(np.hypot(*np.diff(steady, axis=0).T).sum()), advance)

    # Gaps: route states neither covered nor skipped by a detour.
    missing = ~(covered | skipped)
    if route.loop and missing.any() and not missing.all():
        shift = int(np.flatnonzero(~missing)[0])
        rolled = np.roll(missing, -shift)
        for s, e in _runs(rolled):
            length = (e - s) * spacing
            if length >= opt.min_gap_m:
                i = (s + shift) % n_states
                raw.append(dict(kind="gap", from_a=float(route.along[i]), route_len=length,
                                rider_len=0.0, max_sep=0.0, latlon=np.zeros((0, 2))))
    else:
        for s, e in _runs(missing):
            length = float(route.along[e - 1] - route.along[s]) + spacing
            if length >= opt.min_gap_m:
                raw.append(dict(kind="gap", from_a=float(route.along[s]), route_len=min(length, route.length),
                                rider_len=0.0, max_sep=0.0, latlon=np.zeros((0, 2))))

    # Convert to the original route direction.
    L = route.length
    devs: list[Deviation] = []
    for d in raw:
        a0 = d["from_a"]
        a1 = a0 + d["route_len"]
        path = d["latlon"]
        if route.reversed:
            a0, a1 = L - a1, L - a0
            path = path[::-1]
        if route.loop:
            a0, a1 = a0 % L, a1 % L
        if route.loop and a1 < a0:
            # It ends at the finish or begins at the start, and not a few metres past it.
            if a1 <= AT_END_M:
                a1 = L
            elif L - a0 <= AT_END_M:
                a0 = 0.0
        crosses = route.loop and a1 < a0
        devs.append(Deviation(
            number=0, kind=d["kind"],
            route_from_m=round(a0, 1), route_to_m=round(min(a1, L), 1),
            route_len_m=round(d["route_len"], 1), rider_len_m=round(d["rider_len"], 1),
            max_sep_m=round(d["max_sep"], 1),
            rider_latlon=[[float(p[0]), float(p[1])] for p in path],
            crosses_start=bool(crosses),
            incomplete=d.get("incomplete", False),
        ))
    devs.sort(key=lambda d: d.route_from_m)
    for i, d in enumerate(devs, 1):
        d.number = i

    start = None if first_on_along is None else float(route.to_original_along(first_on_along))
    return Analysis(
        direction="reverse" if route.reversed else "forward",
        loop=route.loop,
        route_length_m=round(L, 1),
        start_offset_m=None if start is None else round(start, 1),
        coverage_pct=round(100.0 * covered.mean(), 1),
        deviations=devs,
        stats={"unmatched_m": round(unmatched_m, 1)},
    )
