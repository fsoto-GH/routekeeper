"""Splice accepted changes (detours and added legs) into a RwGPS track.

new track = route up to the leave point + detour path + route from the rejoin point

The first and last points of a path are replaced by the exact places on the route
where the rider left and rejoined, so the new line has no gap or kink there.

A path can be a GPS line or one that the page already put on the roads of the map.
"""
from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Callable, Optional, Sequence

import numpy as np

from .core import InputError, haversine_m

OVERLAP_M = 50.0  # neighbouring changes can overlap a little, from matching noise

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
    begins: list[int] = field(default_factory=list)  # for each of those, the new index where the change starts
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


def shown_along(track: Sequence[dict]) -> np.ndarray:
    """Distances as RideWithGPS shows them.  It measures about 0.1% longer than we do."""
    try:
        d = np.array([float(p["d"]) for p in track])
    except (KeyError, TypeError, ValueError):
        return track_along(track)
    good = np.isfinite(d).all() and d[0] >= 0 and (np.diff(d) >= 0).all() and d[-1] > 0
    return d - d[0] if good else track_along(track)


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
            raise InputError("a change that runs through the start of the route has to be made by hand")
        if r.route_to_m < r.route_from_m:  # equal is fine: a leg added at one point
            raise InputError("a change must not end before it starts")
    for i in range(1, len(reps)):
        a, b = reps[i - 1], reps[i]
        if b.route_from_m < a.route_to_m:
            if a.route_to_m - b.route_from_m > OVERLAP_M or b.route_to_m < a.route_to_m:
                raise InputError("two of the changes overlap. Use only one of them")
            reps[i] = replace(b, route_from_m=a.route_to_m)

    along = track_along(track_points)
    lats = np.array([p["y"] for p in track_points], dtype=float)
    lons = np.array([p["x"] for p in track_points], dtype=float)
    on_route = lambda m: [float(np.interp(m, along, lats)), float(np.interp(m, along, lons))]
    new: list[dict] = []
    old_to_new: list[Optional[int]] = [None] * len(track_points)
    changed: list[tuple[int, int]] = []
    begins: list[int] = []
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
        path = [on_route(r.route_from_m), *path[1:-1], on_route(r.route_to_m)]
        if new and haversine_m(new[-1]["y"], new[-1]["x"], *path[0]) < 1.0:
            path = path[1:]
            begin = len(new) - 1
        else:
            begin = len(new)
        lo = len(new)
        for lat, lon in path:
            new.append({"x": float(lon), "y": float(lat)})
        if len(new) > lo:
            changed.append((lo, len(new) - 1))
            begins.append(begin)
        removed += r.route_to_m - r.route_from_m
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
    return Splice(new, old_to_new, changed, begins, round(removed, 1), round(added, 1))
