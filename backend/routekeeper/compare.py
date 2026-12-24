"""Compare a RideWithGPS route with a ride, and report where they differ.

Nothing is written to RideWithGPS.  From routekeeper/backend:

  python -m routekeeper.compare --route 12345678 ride.fit
  python -m routekeeper.compare --route 12345678 --trip 98765432
  python -m routekeeper.compare --route route.gpx ride1.gpx ride2.gpx

RWGPS_API_KEY and RWGPS_AUTH_TOKEN are needed for private routes and for --trip.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

import numpy as np

from .geo.clean import CleanRide, clean_ride, parse_file
from .geo.core import Fix, InputError
from .geo.deviations import Analysis, Deviation, analyse, controle_points
from .geo.match import match_ride
from .geo.splice import track_along
from .rwgps import RwgpsClient, RwgpsError, trip_fixes


def compare(route: dict, files: list[list[list[Fix]]]) -> Analysis:
    """route: RwGPS route JSON.  files: one parsed file (list of segments) per upload."""
    return compare_ride(route, clean_ride(files))


def compare_ride(route: dict, ride: CleanRide) -> Analysis:
    track = route.get("track_points") or []
    if len(track) < 2:
        raise InputError("the route has no track")
    if not ride.segments:
        raise InputError("the ride has no usable GPS points")
    match = match_ride([p["y"] for p in track], [p["x"] for p in track], ride)
    result = analyse(match, controle_points(route))
    _to_track_distances(result, match.route.orig_along, track_along(track))
    result.stats.update(ride.stats)
    return result


def _to_track_distances(a: Analysis, matched: np.ndarray, track: np.ndarray) -> None:
    """Restate places on the route in the distances the rest of the program uses.

    The matcher works on a flat projection.  Its distances drift from the real
    ones by more than 100 m over 400 km, enough to cut a change in at the wrong
    place.
    """
    real = lambda m: round(float(np.interp(m, matched, track)), 1)
    length = float(track[-1])
    for d in a.deviations:
        d.route_from_m, d.route_to_m = real(d.route_from_m), real(d.route_to_m)
        d.route_len_m = round(d.route_to_m - d.route_from_m + (length if d.crosses_start else 0.0), 1)
    if a.start_offset_m is not None:
        a.start_offset_m = real(a.start_offset_m)
    a.route_length_m = round(length, 1)


def id_from(text: str, kind: str) -> str:
    """Accept 12345 or a ridewithgps.com link."""
    m = re.fullmatch(r"[0-9]{1,12}", text.strip()) or re.search(rf"ridewithgps\.com/{kind}s/([0-9]{{1,12}})(?![0-9])", text)
    if not m:
        raise InputError(f"that is not a RideWithGPS {'ride' if kind == 'trip' else kind} link or number")
    return m.group(m.lastindex or 0)


def _describe(d: Deviation) -> str:
    where = f"{d.route_from_m / 1000:.1f}-{d.route_to_m / 1000:.1f} km"
    if d.kind == "gap":
        return f"{where}: no ride data for {d.route_len_m / 1000:.1f} km of the route"
    text = (f"{where}: route {d.route_len_m / 1000:.1f} km, ridden {d.rider_len_m / 1000:.1f} km "
            f"({d.delta_m / 1000:+.1f} km), up to {d.max_sep_m:.0f} m away")
    return text + (" [some ride data missing]" if d.incomplete else "")


def report(a: Analysis) -> str:
    lines = [f"Route {a.route_length_m / 1000:.1f} km, ridden {'in reverse' if a.direction == 'reverse' else 'forward'}"
             + (f" from {a.start_offset_m / 1000:.1f} km" if a.start_offset_m is not None else "")
             + f", {a.coverage_pct:.1f}% of it covered"]
    titles = {"detour": "Detours (possible route changes)", "gap": "Not covered by the ride",
              "controle": "Stops at a controle", "spur": "Out and back (shops, wrong turns, added legs)"}
    for kind, title in titles.items():
        found = [d for d in a.deviations if d.kind == kind]
        lines.append(f"\n{title}: {len(found) or 'none'}")
        for d in found:
            lines.append(f"  #{d.number} {_describe(d)}")
            if d.rider_latlon:
                lat, lon = d.rider_latlon[0]
                lines.append(f"     https://www.openstreetmap.org/?mlat={lat:.5f}&mlon={lon:.5f}#map=16/{lat:.5f}/{lon:.5f}")
    return "\n".join(lines)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="routekeeper.compare", description="Compare a RideWithGPS route with a ride.")
    ap.add_argument("--route", required=True, help="RwGPS route id or link, or a local .gpx file")
    ap.add_argument("--trip", help="RwGPS ride (trip) id or link, instead of ride files")
    ap.add_argument("files", nargs="*", help="ride files (.gpx or .fit); several files count as one ride")
    args = ap.parse_args(argv)
    if bool(args.trip) == bool(args.files):
        ap.error("give either ride files or --trip")

    def client() -> RwgpsClient:
        key, token = os.environ.get("RWGPS_API_KEY"), os.environ.get("RWGPS_AUTH_TOKEN")
        if key and token:
            return RwgpsClient(key, token)
        if args.trip:
            raise InputError("set RWGPS_API_KEY and RWGPS_AUTH_TOKEN to read your rides")
        return RwgpsClient()  # public routes only

    try:
        if args.route.lower().endswith(".gpx"):
            segs = parse_file(Path(args.route).read_bytes(), args.route)
            route = {"track_points": [{"x": f.lon, "y": f.lat} for s in segs for f in s]}
        else:
            route_id = id_from(args.route, "route")
            route = client().route(route_id)
        if args.trip:
            files = [trip_fixes(client().trip(id_from(args.trip, "trip")))]
        else:
            files = [parse_file(Path(f).read_bytes(), f) for f in args.files]
        print(report(compare(route, files)))
    except (ValueError, OSError, RwgpsError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
