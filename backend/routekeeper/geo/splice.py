"""Splice accepted changes (detours and added legs) into a RwGPS track.

new track = route up to the leave point + detour path + route from the rejoin point

The detour path should already be snapped to roads (see snap.py); raw GPS is
accepted too, for tests and as a fallback.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable, Optional, Sequence

import numpy as np

from .core import haversine_m

Snapper = Callable[[list[list[float]]], list[list[float]]]


@dataclass
class Replacement:
    route_from_m: float
    route_to_m: float
    path_latlon: list[list[float]]  # in the route's direction, leave -> rejoin
    crosses_start: bool = False
    deviation_id: Optional[str] = None


@dataclass
class Splice:
    track: list[dict]                      # RwGPS-style {x, y, d, ...}
    old_to_new: list[Optional[int]]        # None = vertex removed
    changed: list[tuple[int, int]] = field(default_factory=list)  # inserted new-index ranges, inclusive
    removed_m: float = 0.0
    added_m: float = 0.0

    @property
    def length_m(self) -> float:
        return float(self.track[-1]["d"]) if self.track else 0.0


def track_along(track_points: Sequence[dict]) -> np.ndarray:
    lat = np.array([p["y"] for p in track_points], dtype=float)
    lon = np.array([p["x"] for p in track_points], dtype=float)
    steps = haversine_m(lat[:-1], lon[:-1], lat[1:], lon[1:])
    return np.concatenate([[0.0], np.cumsum(steps)])


def _path_len(latlon: Sequence[Sequence[float]]) -> float:
    a = np.asarray(latlon, dtype=float).reshape(-1, 2)
    if len(a) < 2:
        return 0.0
    return float(haversine_m(a[:-1, 0], a[:-1, 1], a[1:, 0], a[1:, 1]).sum())


def splice_track(track_points: Sequence[dict], replacements: Sequence[Replacement],
                 snap: Optional[Snapper] = None) -> Splice:
    if not track_points:
        raise ValueError("route has no track points")
    reps = sorted(replacements, key=lambda r: r.route_from_m)
    for r in reps:
        if r.crosses_start:
            raise ValueError("a detour that crosses the start/finish of a loop must be edited by hand")
        if r.route_to_m < r.route_from_m:  # equal is fine: a leg added at one point
            raise ValueError("a change must not end before it starts")
    for a, b in zip(reps, reps[1:]):
        if b.route_from_m < a.route_to_m:
            raise ValueError("accepted detours overlap; reject one of them")

    along = track_along(track_points)
    new: list[dict] = []
    old_to_new: list[Optional[int]] = [None] * len(track_points)
    changed: list[tuple[int, int]] = []
    removed = added = 0.0

    k = 0  # next old vertex to copy
    for r in reps:
        ia = int(np.searchsorted(along, r.route_from_m, side="right")) - 1
        ib = int(np.searchsorted(along, r.route_to_m, side="left"))
        ia = max(ia, k - 1)
        ib = min(max(ib, ia + 1), len(track_points) - 1)
        for j in range(k, ia + 1):
            old_to_new[j] = len(new)
            new.append(dict(track_points[j]))
        path = snap(r.path_latlon) if snap else r.path_latlon
        lo = len(new)
        for lat, lon in path:
            new.append({"x": float(lon), "y": float(lat)})
        if len(new) > lo:
            changed.append((lo, len(new) - 1))
        removed += float(along[ib] - along[max(ia, 0)])
        added += _path_len(path)
        k = ib

    for j in range(k, len(track_points)):
        old_to_new[j] = len(new)
        new.append(dict(track_points[j]))

    lat = np.array([p["y"] for p in new])
    lon = np.array([p["x"] for p in new])
    d = np.concatenate([[0.0], np.cumsum(haversine_m(lat[:-1], lon[:-1], lat[1:], lon[1:]))])
    for p, dist in zip(new, d):
        p["d"] = round(float(dist), 1)
    return Splice(new, old_to_new, changed, round(removed, 1), round(added, 1))
