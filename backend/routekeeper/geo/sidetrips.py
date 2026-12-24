"""Find side trips within a ridden line: the rider leaves a spot and comes back to it.

A stop at a store on the way is the usual one.  Someone who wants the rest of a
change can leave these out.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .core import WOBBLE_M, cumulative, simplify

BACK_M = 30.0       # this close to where they left is "back" (points are about 25 m apart)
MIN_M = 80.0        # shorter ones are corners and GPS noise
MAX_M = 1500.0      # longer ones are more than a stop
TOGETHER_M = 60.0   # side trips closer than this belong to one stop


@dataclass
class SideTrip:
    cuts: list[tuple[int, int]]   # points i and j stay, the points between them go
    at_m: float                   # distance along the line where it starts
    length_m: float               # how much shorter the line gets without it


def _length(xy: np.ndarray) -> float:
    return float(cumulative(xy[simplify(xy, WOBBLE_M)])[-1])


def side_trips(xy: np.ndarray) -> list[SideTrip]:
    """Side trips along a line in metres, in order.  A line that is all one side trip has none."""
    if len(xy) < 4:
        return []
    along = cumulative(xy)
    trips: list[SideTrip] = []
    last_end, i = -np.inf, 0
    while i < len(xy) - 2:
        lo, hi = np.searchsorted(along, [along[i] + MIN_M, along[i] + MAX_M])
        back = np.flatnonzero(np.hypot(*(xy[lo:hi] - xy[i]).T) <= BACK_M)
        if not len(back):
            i += 1
            continue
        j = int(lo + back[-1])
        if (i, j) == (0, len(xy) - 1):
            return []
        saved = max(0.0, _length(xy[i : j + 1]) - float(np.hypot(*(xy[j] - xy[i]))))
        if trips and along[i] - last_end <= TOGETHER_M:
            trips[-1].cuts.append((i, j))
            trips[-1].length_m += saved
        else:
            trips.append(SideTrip([(i, j)], float(along[i]), saved))
        last_end, i = along[j], j
    return trips
