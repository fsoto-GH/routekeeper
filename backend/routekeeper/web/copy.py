"""Make an edited copy of a route as a new route on the visitor's account.

The original is only read.  Steps: build the new line and its cues, upload it
with the stops, make it public or private at once, then add the cues to the track that
RideWithGPS stored.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date
from typing import Optional, Sequence
from xml.sax.saxutils import escape

import numpy as np

from ..geo.core import WOBBLE_M, InputError, LocalProjection, haversine_m, simplify
from ..geo.cues import CueRemap, Names, for_rwgps, point_for, remap_cues
from ..geo.splice import Replacement, Splice, splice_track, track_along
from ..rwgps import RwgpsClient, RwgpsError
from .present import is_control

log = logging.getLogger("routekeeper")

STEP_M = 25.0           # but points stay this close together, for elevation and cues
ON_ROAD_M = 1.0         # a line from the road map only loses points it does not need
JOIN_M = 100.0          # a change must start and end this close to the route
CROSSING_M = 60.0       # a railroad crossing has to be on the new line
DRIFT_M = 300.0         # how far off a distance measured by the page can be
DESCRIPTION_MAX = 16_000
MADE_FROM = "Edited copy of https://ridewithgps.com/routes/"  # how a copy is recognised later, see changes.py


@dataclass
class Change:
    from_m: float
    to_m: float
    ride_line: list[tuple[float, float]]
    on_roads: bool = False   # the line follows a road map, so there is no wobble to take out
    names: Names = ()


@dataclass
class Crossing:
    """A railroad crossing to warn about: with a cue, an icon on the map, or both."""
    at_m: float   # along the new line, as measured by the page
    lat: float
    lon: float
    text: str
    cue: bool
    icon: bool


@dataclass
class Draft:
    """Everything the copy will be, before anything is sent."""
    splice: Splice
    cues: CueRemap
    stops: list[dict]     # {name, type, description, lat, lon}
    gpx: bytes
    description: str


def _xml(text: str) -> str:
    """Escape, and drop the control characters XML cannot hold."""
    return escape("".join(c for c in text if c >= " " or c in "\t\n"), {'"': "&quot;"})


def _stops(route: dict) -> list[dict]:
    out = []
    for poi in route.get("points_of_interest") or []:
        if poi.get("lat") is None or poi.get("lng") is None:
            continue
        kind = poi.get("type") if isinstance(poi.get("type"), str) else poi.get("poi_type_name")
        out.append({"name": str(poi.get("name") or "").strip() or "Stop",
                    "type": "control" if is_control(poi) else str(kind or "generic").lower(),
                    "description": str(poi.get("description") or ""),
                    "lat": float(poi["lat"]), "lon": float(poi["lng"])})
    return out


def _gpx(name: str, track: Sequence[dict], stops: Sequence[dict]) -> bytes:
    # RideWithGPS takes the kind of stop from <cmt>.
    wpts = "".join(f'<wpt lat="{s["lat"]:.6f}" lon="{s["lon"]:.6f}"><name>{_xml(s["name"])}</name><cmt>{_xml(s["type"])}</cmt>'
                   + (f'<desc>{_xml(s["description"])}</desc>' if s["description"] else "") + "</wpt>" for s in stops)
    points = "".join(f'<trkpt lat="{p["y"]:.6f}" lon="{p["x"]:.6f}"/>' for p in track)
    return ('<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="routekeeper" '
            f'xmlns="http://www.topografix.com/GPX/1/1">{wpts}<trk><name>{_xml(name)}</name><trkseg>{points}</trkseg></trk></gpx>'
            ).encode()


def _describe(route: dict, route_id: str, changes: Sequence[Change], today: date) -> str:
    where = "\n".join(f"- {c.from_m / 1000:.1f} to {c.to_m / 1000:.1f} km ({c.from_m / 1609.344:.1f} to {c.to_m / 1609.344:.1f} mi)"
                      for c in changes)
    text = (f"{MADE_FROM}{route_id}, made with routekeeper on {today.isoformat()}. "
            f"Changed on the original at:\n{where}\n")
    original = str(route.get("description") or "").strip()
    return (text + (f"\n{original}" if original else ""))[:DESCRIPTION_MAX]


def _steady(line: Sequence[tuple[float, float]], wobble_m: float) -> list[list[float]]:
    pts = np.array(line, dtype=float)
    xy = LocalProjection.around(pts[:, 0], pts[:, 1]).to_xy(pts[:, 0], pts[:, 1])
    keep = simplify(xy, wobble_m)
    out = [pts[keep[0]].tolist()]
    for a, b in zip(keep[:-1], keep[1:]):
        n = max(1, int(np.ceil(np.hypot(*(xy[b] - xy[a])) / STEP_M)))
        out += [(pts[a] + (pts[b] - pts[a]) * k / n).tolist() for k in range(1, n + 1)]
    return out


def _crossing_cues(track: Sequence[dict], crossings: Sequence[Crossing]) -> list[dict]:
    lat, lon, along = (np.array([p[k] for p in track], dtype=float) for k in ("y", "x", "d"))
    out = []
    for c in crossings:
        xy = LocalProjection(c.lat, c.lon).to_xy(lat, lon)
        a, step = xy[:-1], np.diff(xy, axis=0)
        t = np.clip(-(a * step).sum(1) / np.maximum((step ** 2).sum(1), 1e-9), 0.0, 1.0)
        away = np.hypot(*(a + step * t[:, None]).T)
        at = along[:-1] + t * np.diff(along)
        # Nearest in place, but on the right pass where the line uses a road twice.
        k = int(np.argmin(away + np.maximum(0.0, np.abs(at - c.at_m) - DRIFT_M)))
        if away[k] > CROSSING_M:
            raise InputError("one of the railroad crossings is not on the new line")
        if c.cue:
            i = point_for(along, float(at[k]))
            out.append({"i": i, "x": float(lon[i]), "y": float(lat[i]), "d": float(along[i]), "t": "Danger", "n": c.text, "_e": 1})
    return out


def draft_copy(route: dict, route_id: str, length_m: float, name: str, changes: Sequence[Change], today: date,
               crossings: Sequence[Crossing] = ()) -> Draft:
    track = route["track_points"]
    along = track_along(track)
    if abs(float(along[-1]) - length_m) > 1.0:
        raise RouteChanged("The route has changed since you compared it. Compare again.")
    lat = np.array([p["y"] for p in track], dtype=float)
    lon = np.array([p["x"] for p in track], dtype=float)
    for c in changes:
        if c.to_m < c.from_m:
            raise InputError("a change that runs through the start of the route has to be made by hand")
        if c.from_m < 0 or c.to_m > along[-1] + 1.0:
            raise InputError("one of the changes is not on this route")
        for at, end in ((c.from_m, c.ride_line[0]), (c.to_m, c.ride_line[-1])):
            if haversine_m(float(np.interp(at, along, lat)), float(np.interp(at, along, lon)), *end) > JOIN_M:
                raise InputError("one of the changes does not join this route")
    ordered = sorted(changes, key=lambda c: c.from_m)
    splice = splice_track(track, [Replacement(c.from_m, min(c.to_m, float(along[-1])), _steady(c.ride_line, ON_ROAD_M if c.on_roads else WOBBLE_M))
                                 for c in ordered])
    cues = remap_cues(route.get("course_points") or [], track, splice, names=[c.names for c in ordered])
    if crossings:
        cues.cues = sorted([*cues.cues, *_crossing_cues(splice.track, crossings)], key=lambda c: c["i"])
    stops = _stops(route) + [{"name": c.text, "type": "caution", "description": "", "lat": c.lat, "lon": c.lon} for c in crossings if c.icon]
    return Draft(splice, cues, stops, _gpx(name, splice.track, stops),
                 _describe(route, route_id, ordered, today))


class RouteChanged(Exception):
    pass


def place_cues(cues: Sequence[dict], sent: Sequence[dict], stored: Sequence[dict]) -> list[dict]:
    """Point the cues at the stored track, in case RideWithGPS thinned the one we sent."""
    s_lat, s_lon = (np.array([p[k] for p in sent], dtype=float) for k in ("y", "x"))
    t_lat, t_lon = (np.array([p[k] for p in stored], dtype=float) for k in ("y", "x"))
    same = len(sent) == len(stored) and float(haversine_m(s_lat, s_lon, t_lat, t_lon).max()) < 5.0
    out = []
    s_along, t_along = track_along(sent), track_along(stored)
    scale = float(t_along[-1]) / max(float(s_along[-1]), 1.0)
    for c in cues:
        i = c["i"]
        if not same:
            # Nearest in place, but on the right pass where the route uses a road twice.
            away = haversine_m(s_lat[i], s_lon[i], t_lat, t_lon)
            drift = np.abs(t_along - float(s_along[i]) * scale)
            i = int(np.argmin(away + np.maximum(0.0, drift - 200.0)))
        out.append({**c, "i": i, "x": float(t_lon[i]), "y": float(t_lat[i]), "d": round(float(t_along[i]), 1)})
    return sorted(out, key=lambda c: c["i"])


def send_copy(client: RwgpsClient, draft: Draft, name: str, private: bool = False) -> dict:
    new_id = client.create_route(draft.gpx, name, draft.description)
    url = f"https://ridewithgps.com/routes/{new_id}"
    # First of all: a new route takes the account's default, which can be either.
    wanted = "private" if private else "public"
    visible_ok = False
    for _ in range(3):
        try:
            visible_ok = client.update_route(new_id, visibility=wanted).get("visibility") == wanted
        except RwgpsError as e:
            log.warning("could not make a copy %s: %s", wanted, e.status)
        if visible_ok:
            break
    # From here on the route exists, so problems are reported with it, not instead of it.
    stored: dict = {}
    cues_ok = not draft.cues.cues
    try:
        stored = client.route(new_id)
        visible_ok = stored.get("visibility", wanted if visible_ok else None) == wanted
        if draft.cues.cues:
            placed = place_cues(draft.cues.cues, draft.splice.track, stored["track_points"])
            after = client.update_route(new_id, course_points=for_rwgps(placed))
            cues_ok = "course_points" not in after or len(after["course_points"]) == len(placed)
    except (RwgpsError, KeyError, ValueError, IndexError, TypeError) as e:
        log.warning("a copy was made without its cues: %s", type(e).__name__)
    return {
        "id": new_id, "url": url, "name": name,
        "length_m": round(float(stored.get("distance") or draft.splice.length_m), 1),
        "visibility": wanted, "visibility_ok": visible_ok, "cues_ok": cues_ok,
    }
