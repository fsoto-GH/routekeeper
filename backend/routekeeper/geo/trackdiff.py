"""Find where two versions of a route differ.

A copy keeps the original's track points outside the changed sections, so the two
are lined up point by point, like two versions of a text.  Differences too small
to be another road (rounding, or points that RideWithGPS left out) are ignored.
"""
from __future__ import annotations

from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Sequence

import numpy as np
from scipy.spatial import cKDTree

from .core import InputError, LocalProjection, cumulative, resample

APART_M = 15.0     # a line this far from the other one is another road
LONGER_M = 30.0    # so is one this much longer: the same road, but more times
JOIN_M = 100.0     # differences closer together than this are one change
SAME_LINE_M = 3.0  # up to here the lines still run together at the ends of a change
LEAST_SHARED = 0.2


@dataclass
class Section:
    """One change, in metres along each route.  Either side can be empty."""
    old_from: float
    old_to: float
    new_from: float
    new_to: float


@dataclass
class TrackDiff:
    sections: list[Section]
    _old: np.ndarray  # places that are the same on both, in metres along each
    _new: np.ndarray

    def new_place(self, old_m: float) -> float | None:
        """The same place on the new route, or None when it is on a replaced part."""
        if any(s.old_from + 1 < old_m < s.old_to - 1 for s in self.sections):
            return None
        return float(np.interp(old_m, self._old, self._new))


def _xy(track: Sequence[dict], proj: LocalProjection) -> np.ndarray:
    return proj.to_xy(np.array([p["y"] for p in track], dtype=float), np.array([p["x"] for p in track], dtype=float))


def _apart(a: np.ndarray, b: np.ndarray) -> float:
    a, b = resample(a, 5.0)[0], resample(b, 5.0)[0]
    return max(float(cKDTree(b).query(a)[0].max()), float(cKDTree(a).query(b)[0].max()))


def _shared_start(a: np.ndarray, b: np.ndarray) -> float:
    """How far two lines from the same point run together."""
    step = 5.0
    along_a, along_b = cumulative(a), cumulative(b)
    n = int(min(along_a[-1], along_b[-1]) // step) + 1
    s = np.arange(n) * step
    at = lambda line, along: np.c_[np.interp(s, along, line[:, 0]), np.interp(s, along, line[:, 1])]
    gone = np.flatnonzero(np.hypot(*(at(a, along_a) - at(b, along_b)).T) > SAME_LINE_M)
    return float(s[max(0, gone[0] - 1)] if len(gone) else s[-1])


def track_diff(old: Sequence[dict], new: Sequence[dict], old_along: np.ndarray, new_along: np.ndarray) -> TrackDiff:
    proj = LocalProjection.around(np.array([p["y"] for p in old], dtype=float), np.array([p["x"] for p in old], dtype=float))
    a, b = _xy(old, proj), _xy(new, proj)
    key = lambda p: (round(float(p["y"]), 5), round(float(p["x"]), 5))
    blocks = SequenceMatcher(None, [key(p) for p in old], [key(p) for p in new], autojunk=False).get_matching_blocks()

    # The start and end count as shared, so a change can run up to either.
    pairs = [(0, 0), *((m.a + k, m.b + k) for m in blocks for k in range(m.size)), (len(a) - 1, len(b) - 1)]
    found: list[tuple[int, int, int, int]] = []
    for (i0, j0), (i1, j1) in zip(pairs, pairs[1:]):
        if i1 - i0 <= 1 and j1 - j0 <= 1 and max(np.hypot(*(a[i0] - b[j0])), np.hypot(*(a[i1] - b[j1]))) <= SAME_LINE_M:
            continue
        length = (old_along[i1] - old_along[i0], new_along[j1] - new_along[j0])
        if abs(length[0] - length[1]) <= LONGER_M and _apart(a[i0:i1 + 1], b[j0:j1 + 1]) <= APART_M:
            continue
        if found and old_along[i0] - old_along[found[-1][1]] < JOIN_M and new_along[j0] - new_along[found[-1][3]] < JOIN_M:
            found[-1] = (found[-1][0], i1, found[-1][2], j1)
        else:
            found.append((i0, i1, j0, j1))

    replaced = sum(old_along[i1] - old_along[i0] for i0, i1, _, _ in found)
    if replaced > (1 - LEAST_SHARED) * old_along[-1]:
        raise InputError("these two routes have too little in common to show what changed. Check that they belong together")

    sections = []
    for i0, i1, j0, j1 in found:
        # Track points can be far apart, so move the ends to where the lines really part and meet.
        olds, news = a[i0:i1 + 1], b[j0:j1 + 1]
        together = np.hypot(*(olds[0] - news[0])) <= SAME_LINE_M, np.hypot(*(olds[-1] - news[-1])) <= SAME_LINE_M
        head = _shared_start(olds, news) if together[0] else 0.0
        room = min(old_along[i1] - old_along[i0], new_along[j1] - new_along[j0]) - head
        tail = min(_shared_start(olds[::-1], news[::-1]) if together[1] else 0.0, max(0.0, room))
        sections.append(Section(old_along[i0] + head, old_along[i1] - tail, new_along[j0] + head, new_along[j1] - tail))
    same = [(old_along[i], new_along[j]) for i, j in pairs]
    return TrackDiff(sections, *(np.array(v, dtype=float) for v in zip(*same)))
