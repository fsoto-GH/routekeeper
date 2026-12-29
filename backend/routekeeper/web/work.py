"""The heavy part of a comparison.

It runs in a separate process, so a slow or hostile file cannot freeze the
server, and the server can stop it.  Everything passed in and out is picklable.
"""
from __future__ import annotations

import math
from datetime import date, timedelta
from typing import Optional

from ..compare import compare_ride
from ..geo.clean import clean_ride, parse_file
from ..geo.core import Fix, InputError, TooManyPoints
from ..rwgps import trip_fixes
from .present import comparison

MAX_CLEAN_POINTS = 100_000   # about 2,500 km
MAX_ROUTE_POINTS = 200_000
MAX_ROUTE_M = 5_000_000


def _on_map(lat, lon) -> bool:
    try:
        return math.isfinite(lat) and math.isfinite(lon) and abs(lat) <= 85 and abs(lon) <= 180
    except TypeError:
        return False


def checked_route(route: dict) -> dict:
    """The route without broken points, refusing sizes that would exhaust the server."""
    track = [p for p in route.get("track_points") or [] if isinstance(p, dict) and _on_map(p.get("y"), p.get("x"))]
    if len(track) < 2:
        raise InputError("that route has no track")
    length = sum(math.hypot((b["y"] - a["y"]) * 111_000, (b["x"] - a["x"]) * 111_000 * math.cos(math.radians(a["y"])))
                 for a, b in zip(track, track[1:]))
    if len(track) > MAX_ROUTE_POINTS or length > MAX_ROUTE_M:
        raise InputError("that route is too long to compare")
    out = {**route, "track_points": track}
    if len(track) != len(route["track_points"]):
        # The cues' indices no longer fit, so let them be placed by position.
        out["course_points"] = [{k: v for k, v in c.items() if k != "i"} for c in route.get("course_points") or []]
    return out


def _local_date(fix: Fix) -> Optional[date]:
    """The date where the ride started.  Files record UTC, so estimate the offset from the longitude."""
    summer = 4 <= fix.time.month <= 10 and fix.lat > 24 and -170 < fix.lon < 40  # where clocks go forward
    try:
        return (fix.time + timedelta(hours=round(fix.lon / 15) + summer)).date()
    except OverflowError:
        return None


def crunch(route: dict, route_id: str, files: list[tuple[str, bytes]], trip: Optional[dict],
           trip_date: Optional[date], max_points: int) -> dict:
    """Compare a route with uploaded files, or with a RideWithGPS ride if `trip` is given."""
    parsed: list[list[list[Fix]]] = []
    if trip is not None:
        if len(trip.get("track_points") or []) > max_points:
            raise TooManyPoints(f"{len(trip['track_points']):,} points, limit {max_points:,}")
        parsed.append(trip_fixes(trip))
    left = max_points
    for filename, data in files:
        try:
            parsed.append(parse_file(data, filename, left))
        except TooManyPoints:
            raise TooManyPoints(f"more than {max_points:,} points")  # it stops reading there
        except InputError:
            raise
        except Exception as e:  # any parser failure means a broken file
            raise InputError(f"{filename} could not be read. Is it a complete GPX or FIT file?") from e
        left = max(1, left - sum(len(seg) for seg in parsed[-1]))

    parsed = [[[f for f in seg if _on_map(f.lat, f.lon)] for seg in segs] for segs in parsed]
    fixes = [f for segs in parsed for seg in segs for f in seg]
    if not fixes:
        raise InputError("that ride has no GPS points")
    day = trip_date
    if day is None:
        timed = [f for f in fixes if f.time]
        day = _local_date(min(timed, key=lambda f: f.time)) if timed else None

    ride = clean_ride(parsed)
    del parsed, fixes  # hundreds of megabytes for a ride of several days, and matching needs some too
    if ride.n_points > MAX_CLEAN_POINTS:
        raise TooManyPoints(f"{ride.n_points:,} points after cleaning, limit {MAX_CLEAN_POINTS:,}")
    result = compare_ride(route, ride)
    if result.coverage_pct < 0.5:
        raise InputError("that ride does not follow this route anywhere. Check that they belong together")
    return comparison(route, route_id, ride, result, (trip or {}).get("name"), day)
