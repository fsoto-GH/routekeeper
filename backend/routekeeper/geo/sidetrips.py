"""Find side trips within a ridden line: the rider leaves a spot and comes back to it.

A stop at a store on the way is one, and so is a wrong turn: out along a road,
and back along the same road.  Someone who wants the rest of a change can leave
these out.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.spatial import cKDTree

from .core import WOBBLE_M, cumulative, resample, simplify

BACK_M = 30.0       # this close to where they left is "back" (points are about 25 m apart)
MIN_M = 80.0        # shorter ones are corners and GPS noise
MAX_M = 1500.0      # longer ones are more than a stop, unless the way back was the way out
MAX_BACK_M = 40000.0  # there and back along one road
ENDS_M = 100.0      # with its ends this close, the line is one trip out and back itself
TURN_M = 60.0       # going less far than this can be a roundabout
TOGETHER_M = 60.0   # side trips closer than this belong to one stop


@dataclass
class SideTrip:
    cuts: list[tuple[int, int]]   # points i and j stay, the points between them go
    at_m: float                   # distance along the line where it starts
    length_m: float               # how much shorter the line gets without it
    turned_back: bool             # it went back the way it came


def _length(xy: np.ndarray) -> float:
    return float(cumulative(xy[simplify(xy, WOBBLE_M)])[-1])


def _back_along(part: np.ndarray, near_m: float, most_m: float) -> bool:
    """Whether the second half of a line follows the first half back: half of it within near_m, nearly all within most_m."""
    points = resample(part, 10.0)[0]
    half = len(points) // 2
    way = np.gradient(points, axis=0)

    def beside(a: slice, b: slice) -> np.ndarray:
        away, at = cKDTree(points[b]).query(points[a])
        same_way = (way[a] * way[b][at]).sum(axis=1) > 0
        same_way &= np.abs(np.arange(len(points))[a] - half) > 3  # it turns around there
        return np.where(same_way, 1e9, away)  # a second lap is not the way back

    out, back = slice(0, half + 1), slice(half, None)
    away = np.concatenate([beside(back, out), beside(out, back)])
    return bool(np.quantile(away, 0.5) <= near_m and np.quantile(away, 0.9) <= most_m)


def _turned_back(part: np.ndarray) -> bool:
    """Stricter than BACK_M: the two sides of a hairpin bend can be 25 m apart."""
    return bool(np.hypot(*(part - part[0]).T).max() >= TURN_M) and _back_along(part, 12.0, 20.0)


def _starts_back(xy: np.ndarray, along: np.ndarray, i: int, j: int) -> bool:
    """A quick look before the thorough one: the way out was also near the end of the way back."""
    out = xy[np.searchsorted(along, along[i] + 150.0)]
    lo, hi = np.searchsorted(along, [along[j] - 350.0, along[j] - 50.0])
    return bool(len(xy[lo:hi]) and np.hypot(*(xy[lo:hi] - out).T).min() <= 2 * BACK_M)


def _back_at(xy: np.ndarray, along: np.ndarray, i: int) -> int | None:
    """The last point that is back at point i, or None."""
    lo, stop, hi = np.searchsorted(along, [along[i] + MIN_M, along[i] + MAX_M, along[i] + MAX_BACK_M])
    back = lo + np.flatnonzero(np.hypot(*(xy[lo:hi] - xy[i]).T) <= BACK_M)
    if not len(back):
        return None
    # The rider can pass here several times.  Of each time, take the last point.
    for j in back[np.append(np.diff(back) > 1, True)][::-1]:
        if j < stop or _starts_back(xy, along, i, int(j)) and _back_along(xy[i : j + 1], BACK_M, BACK_M):
            return int(j)
    near = back[back < stop]
    return int(near[-1]) if len(near) else None


def side_trips(xy: np.ndarray) -> list[SideTrip]:
    """Side trips along a line in metres, in order.  A line that is all one side trip has none."""
    if len(xy) < 4:
        return []
    along = cumulative(xy)
    apart = np.hypot(*(xy[-1] - xy[0])) > ENDS_M
    trips: list[SideTrip] = []
    last_end, i = -np.inf, 0
    while i < len(xy) - 2:
        j = _back_at(xy, along, i)
        if j is None:
            i += 1
            continue
        if (i, j) == (0, len(xy) - 1):
            return []
        if not apart and along[j] - along[i] > MAX_M:
            i = j  # nearly all of the line, and a piece of it is no side trip either
            continue
        saved = max(0.0, _length(xy[i : j + 1]) - float(np.hypot(*(xy[j] - xy[i]))))
        turned = bool(apart) and _turned_back(xy[i : j + 1])
        if trips and along[i] - last_end <= TOGETHER_M:
            trips[-1].cuts.append((i, j))
            trips[-1].length_m += saved
            trips[-1].turned_back &= turned
        else:
            trips.append(SideTrip([(i, j)], float(along[i]), saved, turned))
        last_end, i = along[j], j
    return trips
