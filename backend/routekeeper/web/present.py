"""Turn a route, a ride and their comparison into the JSON the page uses (see API.md)."""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Optional

import numpy as np
from scipy.spatial import cKDTree

from ..geo.clean import CleanRide
from ..geo.core import InputError, LocalProjection, haversine_m, resample
from ..geo.deviations import Analysis, Deviation
from ..geo.sidetrips import side_trips
from ..geo.splice import track_along

SKIP_RIDE_M = 200.0     # a skipped section has less riding than this
LOOP_CLOSE_M = 500.0
SAME_ROAD_M = 30.0      # riding this close to the route is riding on it
AT_CONTROL_M = 100.0    # riding this close to a control is going to it
SAME_CONTROL_M = 500.0  # a POI and a cue this close are the same control

_CONTROL = re.compile(r"\bcontr[oô]le?s?\b", re.IGNORECASE)
_NUMBERED = re.compile(r"^\W*(contr[oô]le?|checkpoint)\s*#?\s*(\d+)\b", re.IGNORECASE)

# "Control Photo: Monroe Harbor. 400 E Monroe" is about Monroe Harbor.
_KIND = r"(?:photo|info(?:rmation)?|question|open|staffed|manned|un?timed|timed|secret|stop)"
_SAYS_CONTROL = re.compile(rf"^\W*(?:{_KIND}\s+)?(?:contr[oô]le?|checkpoint)\b(?:\s+{_KIND}(?=\s*(?:[^\w\s]|$)))*(?:\W+(?:at|in)\b)?\W*", re.IGNORECASE)
# Where the name stops: punctuation, the side of the road, a turn, or a house number.
_NAME_ENDS = re.compile(r"\s*[,;:(\n]|\.\s|\s+(?:on|to)\s+(?:the\s+)?(?:left|right)\b|\s+turn\s+(?:left|right)\b|\s+\d{3,}(?:\s*-\s*\d+)?\s+\w", re.IGNORECASE)
UNNAMED = "Control"     # the page knows this one, and says "the next control" instead


def _latlon(points) -> list[list[float]]:
    return [[round(float(a), 5), round(float(b), 5)] for a, b in points]


def short_name(label: str, more: object = "") -> str:
    """'Control 2: Walgreen's on right, 2155 Randall Rd' -> 'Control 2', and 'Control: BP on right' -> 'BP'.

    `more` is the description, for a control whose label does not name it.  Never empty."""
    m = _NUMBERED.match(label)
    if m:
        return f"{'Checkpoint' if m.group(1).lower() == 'checkpoint' else 'Control'} {m.group(2)}"
    for text in (label, more if isinstance(more, str) else ""):
        text = _SAYS_CONTROL.sub("", text, count=1).strip()
        text = _NAME_ENDS.split(text, maxsplit=1)[0].strip(" .-–") or text
        if re.search(r"\w", text) and not text.lower().startswith("http"):
            return text if len(text) <= 32 else text[:31].rstrip() + "…"
    return UNNAMED


def is_control(poi: dict) -> bool:
    kind = " ".join(str(poi.get(k) or "") for k in ("poi_type_name", "type_name", "type"))
    return bool(_CONTROL.search(kind) or _NUMBERED.match(str(poi.get("name") or "").strip()))


def _candidates(route: dict):
    """(lat, lon, label, description, distance along or None) for every control, best source first."""
    for cue in route.get("course_points") or []:
        label = str(cue.get("n") or "").strip()
        # A generic cue counts only when it names the control, not "Depart control and continue".
        if cue.get("y") is not None and cue.get("x") is not None and (str(cue.get("t") or "").lower() == "control" or _NUMBERED.match(label)):
            yield float(cue["y"]), float(cue["x"]), label or UNNAMED, cue.get("description"), cue.get("i")
    for poi in route.get("points_of_interest") or []:
        label = str(poi.get("name") or "").strip()
        if poi.get("lat") is not None and poi.get("lng") is not None and is_control(poi):
            yield float(poi["lat"]), float(poi["lng"]), label or UNNAMED, poi.get("description"), None


def controls(route: dict, along: np.ndarray) -> list[dict]:
    track = route["track_points"]
    lat = np.array([p["y"] for p in track], dtype=float)
    lon = np.array([p["x"] for p in track], dtype=float)
    out: list[dict] = []
    for la, lo, label, more, index in _candidates(route):
        if index is None or not 0 <= int(index) < len(track):
            index = int(haversine_m(la, lo, lat, lon).argmin())
        at, name = float(along[int(index)]), short_name(label, more)
        same = next((c for c in out if (c["name"] == name and _NUMBERED.match(label)) or
                     float(haversine_m(la, lo, c["lat"], c["lon"])) < SAME_CONTROL_M and abs(c["at_m"] - at) < 2 * SAME_CONTROL_M), None)
        if same and same["name"] == UNNAMED:
            same["name"] = name  # the icon can know what the cue does not say
        if not same:
            out.append({"name": name, "label": label, "lat": round(la, 5), "lon": round(lo, 5), "at_m": round(at, 1)})
    return sorted(out, key=lambda c: c["at_m"])


def route_summary(route: dict, route_id: Optional[str], along: Optional[np.ndarray] = None) -> dict:
    """`along` replaces our own distances along the track."""
    track = route.get("track_points") or []
    if len(track) < 2:
        raise InputError("That route has no track.")
    along = track_along(track) if along is None else along
    first, last = track[0], track[-1]
    return {
        "id": route_id, "name": str(route.get("name") or "Untitled route"),
        "url": f"https://ridewithgps.com/routes/{route_id}" if route_id else None,
        "length_m": round(float(along[-1]), 1),
        "loop": float(haversine_m(first["y"], first["x"], last["y"], last["x"])) <= LOOP_CLOSE_M,
        "track": _latlon((p["y"], p["x"]) for p in track),
        "controls": controls(route, along),
    }


def _section(track: list[dict], along: np.ndarray, a: float, b: float) -> list[tuple[float, float]]:
    lat = np.array([p["y"] for p in track], dtype=float)
    lon = np.array([p["x"] for p in track], dtype=float)
    at = lambda m: (float(np.interp(m, along, lat)), float(np.interp(m, along, lon)))
    inside = np.flatnonzero((along > a) & (along < b))
    return [at(a), *((float(lat[i]), float(lon[i])) for i in inside), at(b)]


def _near(at: float, length: float, ctrls: list[dict]) -> dict:
    places = [("Start", 0.0), *((c["name"], c["at_m"]) for c in ctrls), ("Finish", length)]
    # A control at the start or finish is the better name for that place.
    name, where = min(places, key=lambda p: (round(abs(at - p[1]), -2), p[0] in ("Start", "Finish")))
    return {"name": name, "offset_m": round(at - where, 1)}


def _ridden(line: list[tuple[float, float]], ride: CleanRide) -> bool:
    """Did the ride go along this whole line at some point?"""
    lat, lon = (np.array(v, dtype=float) for v in zip(*line))
    proj = LocalProjection.around(lat, lon)
    points, _ = resample(proj.to_xy(lat, lon), 10.0)
    ridden = np.vstack([proj.to_xy(s[:, 0], s[:, 1]) for s in ride.segments])
    return bool(cKDTree(ridden).query(points)[0].max() <= SAME_ROAD_M)


def _to_control(line: np.ndarray, cuts: list[tuple[int, int]], ctrls: list[dict]) -> bool:
    """Whether leaving these parts out would miss a control that the rider went to."""
    left = np.vstack([line[i : j + 1] for i, j in cuts])
    kept = np.vstack([line[[i, j]] for i, j in cuts])
    nearest = lambda part, c: float(haversine_m(part[:, 0], part[:, 1], c["lat"], c["lon"]).min())
    return any(nearest(left, c) <= AT_CONTROL_M < nearest(kept, c) for c in ctrls)


def _side_trips(d: Deviation, ctrls: list[dict]) -> list[dict]:
    if d.kind != "detour" or len(d.rider_latlon) < 4:
        return []
    line = np.array(d.rider_latlon, dtype=float)
    lat, lon = line.T
    return [{"cuts": [list(c) for c in t.cuts], "at_m": round(t.at_m, 1), "length_m": round(t.length_m, 1),
             "turned_back": t.turned_back and not _to_control(line, t.cuts, ctrls)}
            for t in side_trips(LocalProjection.around(lat, lon).to_xy(lat, lon))]


def _difference(d: Deviation, track: list[dict], along: np.ndarray, ctrls: list[dict], ride: CleanRide) -> dict:
    length = float(along[-1])
    kind = "skip" if d.kind == "detour" and d.rider_len_m < SKIP_RIDE_M else d.kind
    if d.crosses_start:
        line = _section(track, along, d.route_from_m, length) + _section(track, along, 0.0, d.route_to_m)
    else:
        line = _section(track, along, d.route_from_m, d.route_to_m)
    return {
        "n": d.number, "kind": kind, "repeat": kind == "skip" and _ridden(line, ride), "from_m": d.route_from_m, "to_m": d.route_to_m,
        "route_m": d.route_len_m, "ride_m": d.rider_len_m, "max_sep_m": d.max_sep_m,
        "crosses_start": d.crosses_start, "incomplete": d.incomplete,
        "route_line": _latlon(line), "ride_line": _latlon(d.rider_latlon),
        "side_trips": _side_trips(d, ctrls),
        "near": _near(d.route_from_m, length, ctrls),
    }


def _cue_notes(route: dict, along: np.ndarray) -> list[dict]:
    return [{"text": str(c.get("n") or "").strip(), "type": str(c.get("t") or "Generic"), "at_m": round(float(along[c["i"]]), 1)}
            for c in route.get("course_points") or [] if isinstance(c.get("i"), int) and 0 <= c["i"] < len(along)]


def _icons(route: dict) -> list[dict]:
    """The points of interest, which RideWithGPS shows as icons on its map."""
    out = []
    for p in route.get("points_of_interest") or []:
        if p.get("lat") is not None and p.get("lng") is not None:
            kind = p.get("type") if isinstance(p.get("type"), str) else p.get("poi_type_name")
            out.append({"text": str(p.get("name") or "").strip(), "type": str(kind or "generic").lower(),
                        "lat": round(float(p["lat"]), 5), "lon": round(float(p["lng"]), 5)})
    return out


def comparison(route: dict, route_id: Optional[str], ride: CleanRide, result: Analysis,
               ride_name: Optional[str], ride_date: Optional[date | datetime]) -> dict:
    summary = route_summary(route, route_id)
    along = track_along(route["track_points"])
    steps = [haversine_m(s[:-1, 0], s[:-1, 1], s[1:, 0], s[1:, 1]).sum() for s in ride.segments]
    return {
        "route": summary, "cues": _cue_notes(route, along), "icons": _icons(route),
        "ride": {
            "name": ride_name, "date": ride_date.strftime("%Y-%m-%d") if ride_date else None,
            "length_m": round(float(sum(steps)), 1), "lines": [_latlon(s) for s in ride.segments],
        },
        "direction": result.direction, "start_m": result.start_offset_m, "coverage_pct": result.coverage_pct,
        "differences": [_difference(d, route["track_points"], along, summary["controls"], ride) for d in result.deviations],
    }
