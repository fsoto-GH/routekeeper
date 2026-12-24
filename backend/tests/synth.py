"""Synthetic routes and rides for tests, built in local metres around Chicago."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import numpy as np

from routekeeper.geo.core import Fix, LocalProjection, cumulative, resample

PROJ = LocalProjection(41.9, -87.7)
T0 = datetime(2026, 6, 1, 7, 0, tzinfo=timezone.utc)


def route_latlon(waypoints_m, spacing=20.0):
    """Route vertices (lat, lon arrays) densified like a RwGPS track."""
    xy, _ = resample(np.asarray(waypoints_m, dtype=float), spacing)
    ll = PROJ.to_latlon(xy)
    return ll[:, 0], ll[:, 1]


def route_json(waypoints_m, cues=(), pois=()):
    lats, lons = route_latlon(waypoints_m)
    return {
        "track_points": [{"x": float(lo), "y": float(la)} for la, lo in zip(lats, lons)],
        "course_points": list(cues),
        "points_of_interest": list(pois),
    }


def ride(waypoints_m, speed=6.0, noise=4.0, seed=1, stops=(), gaps=(), start_along=0.0):
    """One parsed file (list of segments of Fix) riding along waypoints.

    stops: (along_m, seconds) - stand still with jitter.
    gaps:  (from_m, to_m)     - device off: no fixes, time keeps running.
    """
    rng = np.random.default_rng(seed)
    path = np.asarray(waypoints_m, dtype=float)
    along = cumulative(path)
    total = along[-1]
    dists = np.arange(start_along, total, speed)
    t = T0
    fixes: list[Fix] = []
    stops = sorted(stops)
    si = 0

    def emit(xy, when):
        ll = PROJ.to_latlon(xy + rng.normal(0, noise, 2))[0]
        fixes.append(Fix(float(ll[0]), float(ll[1]), when))

    for d in dists:
        if any(lo <= d < hi for lo, hi in gaps):
            t += timedelta(seconds=1)
            continue
        p = np.array([np.interp(d, along, path[:, 0]), np.interp(d, along, path[:, 1])])
        while si < len(stops) and stops[si][0] <= d:
            for _ in range(int(stops[si][1])):
                emit(p, t)
                t += timedelta(seconds=1)
            si += 1
        emit(p, t)
        t += timedelta(seconds=1)
    return [fixes]


L_ROUTE = [(0, 0), (6000, 0), (6000, 4000)]  # 10 km, one bend
