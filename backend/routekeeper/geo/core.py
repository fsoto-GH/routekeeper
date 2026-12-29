"""Shared geometry helpers: local metric projection, distances, resampling.

All matching work happens in a local equirectangular projection centred on the
route.  Over a brevet-sized area (a few degrees of latitude) the scale error is
a few percent, which is far below the 30-50 m tolerances used for matching.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Optional, Sequence

import numpy as np

EARTH_R = 6_371_008.8  # mean Earth radius, metres


class InputError(ValueError):
    """A problem with a route or ride, in words meant for the user."""


class TooManyPoints(InputError):
    """The visitor gets one sentence. `found` is for the server log, written in web/app.py: a comparison runs
    in another process, and what that one prints or logs is thrown away."""

    def __init__(self, found: str = ""):
        super().__init__(found)
        self.found = found

    def __str__(self) -> str:
        return "that ride has too many points to compare"


@dataclass(frozen=True)
class Fix:
    """One GPS fix from a rider's file."""

    lat: float
    lon: float
    time: Optional[datetime] = None
    ele: Optional[float] = None


class LocalProjection:
    """Equirectangular projection around (lat0, lon0), in metres."""

    def __init__(self, lat0: float, lon0: float):
        self.lat0 = lat0
        self.lon0 = lon0
        self._kx = EARTH_R * np.cos(np.radians(lat0)) * np.pi / 180.0
        self._ky = EARTH_R * np.pi / 180.0

    @classmethod
    def around(cls, lats: Sequence[float], lons: Sequence[float]) -> "LocalProjection":
        lats = np.asarray(lats, dtype=float)
        lons = np.asarray(lons, dtype=float)
        return cls(float((lats.min() + lats.max()) / 2), float((lons.min() + lons.max()) / 2))

    def to_xy(self, lats, lons) -> np.ndarray:
        lats = np.asarray(lats, dtype=float)
        lons = np.asarray(lons, dtype=float)
        x = (lons - self.lon0) * self._kx
        y = (lats - self.lat0) * self._ky
        return np.column_stack([x, y])

    def to_latlon(self, xy: np.ndarray) -> np.ndarray:
        xy = np.asarray(xy, dtype=float).reshape(-1, 2)
        lon = xy[:, 0] / self._kx + self.lon0
        lat = xy[:, 1] / self._ky + self.lat0
        return np.column_stack([lat, lon])


def haversine_m(lat1, lon1, lat2, lon2):
    """Great-circle distance in metres (works on scalars or arrays)."""
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dp = p2 - p1
    dl = np.radians(np.asarray(lon2) - np.asarray(lon1))
    a = np.sin(dp / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 2 * EARTH_R * np.arcsin(np.sqrt(np.clip(a, 0.0, 1.0)))


def step_lengths(xy: np.ndarray) -> np.ndarray:
    """Length of each segment of a polyline (len n-1)."""
    if len(xy) < 2:
        return np.zeros(0)
    return np.hypot(*np.diff(xy, axis=0).T)


def cumulative(xy: np.ndarray) -> np.ndarray:
    """Distance along a polyline at each vertex, starting at 0."""
    return np.concatenate([[0.0], np.cumsum(step_lengths(xy))])


def resample(xy: np.ndarray, spacing: float) -> tuple[np.ndarray, np.ndarray]:
    """Resample a polyline at an even spacing.

    Returns (points, along) where along[k] is the distance of points[k] from
    the start.  The last vertex is always included.
    """
    along = cumulative(xy)
    total = along[-1]
    if total == 0:
        return xy[:1].copy(), np.zeros(1)
    n = int(np.floor(total / spacing))
    targets = np.arange(n + 1) * spacing
    if targets[-1] < total:
        targets = np.append(targets, total)
    x = np.interp(targets, along, xy[:, 0])
    y = np.interp(targets, along, xy[:, 1])
    return np.column_stack([x, y]), targets


WOBBLE_M = 5.0  # GPS wobble up to this size is taken out of a ridden line


def simplify(xy: np.ndarray, tolerance: float) -> np.ndarray:
    """Indices of the points that keep a line within `tolerance` (Douglas-Peucker).

    Takes the wobble out of a GPS line and keeps its corners.
    """
    keep = np.zeros(len(xy), dtype=bool)
    if len(xy):
        keep[[0, -1]] = True
    todo = [(0, len(xy) - 1)]
    while todo:
        a, b = todo.pop()
        if b - a < 2:
            continue
        p, d = xy[a + 1 : b] - xy[a], xy[b] - xy[a]
        size = float(d @ d)
        t = np.clip(p @ d / size, 0.0, 1.0) if size > 0 else np.zeros(len(p))
        away = np.hypot(*(p - t[:, None] * d).T)
        k = int(away.argmax())
        if away[k] > tolerance:
            keep[a + 1 + k] = True
            todo += [(a, a + 1 + k), (a + 1 + k, b)]
    return np.flatnonzero(keep)


def point_at(xy: np.ndarray, along: np.ndarray, dist: float) -> np.ndarray:
    """Interpolated point at a distance along a polyline."""
    return np.array([np.interp(dist, along, xy[:, 0]), np.interp(dist, along, xy[:, 1])])


def bearing_deg(a: np.ndarray, b: np.ndarray) -> float:
    """Compass-style bearing from a to b in projected metres (0 = north, 90 = east)."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    return float((np.degrees(np.arctan2(dx, dy)) + 360.0) % 360.0)
