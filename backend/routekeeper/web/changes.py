"""What changed between a route and its edited copy, worked out from the two routes alone.

Nothing about a copy is stored, so this also works later, and it shows what was
edited on RideWithGPS in the meantime.  Distances are the ones RideWithGPS shows.
"""
from __future__ import annotations

import hashlib
import re
from typing import Optional, Sequence

import numpy as np

from ..geo.core import InputError, haversine_m
from ..geo.splice import shown_along
from ..geo.trackdiff import Section, track_diff
from .copy import MADE_FROM
from .present import SAME_CONTROL_M, UNNAMED, _icons, _latlon, _near, _section, controls, is_control, route_summary, short_name

SAME_CUE_M = 60.0     # the same cue, moved a little
SAME_PLACE_M = 30.0   # another text this close is the same cue, reworded
SAME_ICON_M = 30.0
SAME_SPOT_M = 10.0    # and right here a cue edited by hand is, also with another text and arrow
AT_CHANGE_M = 60.0    # a kept cue this close to the end of a change may be wrong now
ON_ROUTE_M = 100.0    # RideWithGPS attaches stops up to here

_LINK = re.compile(re.escape(MADE_FROM) + r"(\d{1,12})\b")


def original_of(copy: dict) -> Optional[str]:
    """The id of the route a copy was made from, which its description says."""
    found = _LINK.search(str(copy.get("description") or ""))
    return found.group(1) if found else None


def cue_ids(route: dict) -> list[str]:
    """A name for each cue that lasts until the cue is changed or moved."""
    seen: dict[str, int] = {}
    out = []
    for c in route.get("course_points") or []:
        id_ = hashlib.sha256(repr((c.get("i"), c.get("t"), c.get("n"))).encode()).hexdigest()[:16]
        seen[id_] = seen.get(id_, 0) + 1
        out.append(f"{id_}-{seen[id_]}")
    return out


def _cues(route: dict, along: np.ndarray) -> list[dict]:
    track, out = route["track_points"], []
    lat, lon = (np.array([p[k] for p in track], dtype=float) for k in ("y", "x"))
    for id_, c in zip(cue_ids(route), route.get("course_points") or []):
        i = c.get("i")
        if not isinstance(i, int) or not 0 <= i < len(track):
            if c.get("y") is None or c.get("x") is None:
                continue
            i = int(haversine_m(float(c["y"]), float(c["x"]), lat, lon).argmin())
        kind = str(c.get("t") or "Generic")
        out.append({"id": id_, "text": str(c.get("n") or "").strip() or kind, "type": kind, "at_m": round(float(along[i]), 1),
                    "lat": round(float(lat[i]), 5), "lon": round(float(lon[i]), 5),
                    "by_hand": bool(c.get("_e"))})
    return out


def _pair(old: list[dict], new: list[dict], places: list[Optional[float]]) -> dict[int, int]:
    """Which cue of the copy is which cue of the original: the same text first, then the place."""
    pairs: dict[int, int] = {}
    at = np.array([c["at_m"] for c in new], dtype=float)
    for within, same in (
        (SAME_CUE_M, lambda a, b: a["text"] == b["text"] and a["type"] == b["type"]),
        (SAME_PLACE_M, lambda a, b: a["text"] == b["text"] or a["type"] == b["type"]),
        # Not for turns we added: those are to be looked at as new ones.
        (SAME_SPOT_M, lambda a, b: b["by_hand"]),
    ):
        taken = set(pairs.values())
        for i, place in enumerate(places):
            if i in pairs or place is None:
                continue
            near = [int(j) for j in np.flatnonzero(np.abs(at - place) <= within) if j not in taken and same(old[i], new[j])]
            if near:
                pairs[i] = min(near, key=lambda j: abs(at[j] - place))
                taken.add(pairs[i])
    return pairs


def _lost_controls(original: dict, copy: dict, removed: list[dict]) -> list[dict]:
    """Controls of the original that are not on the copy's cue sheet."""
    lost = [{"text": short_name(c["text"]), "lat": c["lat"], "lon": c["lon"]} for c in removed if c["type"].lower() == "control"]
    from_cues = list(lost)
    track = copy["track_points"]
    lat, lon = (np.array([p[k] for p in track], dtype=float) for k in ("y", "x"))
    stops = [p for p in copy.get("points_of_interest") or [] if p.get("lat") is not None and p.get("lng") is not None]

    def attached(p: dict) -> bool:
        # Not every answer of RideWithGPS says it, so go by the distance to the line then.
        return bool(p["distances"]) if "distances" in p else float(haversine_m(float(p["lat"]), float(p["lng"]), lat, lon).min()) <= ON_ROUTE_M

    for poi in original.get("points_of_interest") or []:
        if poi.get("lat") is None or poi.get("lng") is None or not is_control(poi):
            continue
        at = float(poi["lat"]), float(poi["lng"])
        if any(haversine_m(*at, c["lat"], c["lon"]) < SAME_CONTROL_M for c in from_cues):
            continue  # its cue is lost too, and that is one control
        if not any(haversine_m(*at, float(p["lat"]), float(p["lng"])) < 30 and attached(p) for p in stops):
            lost.append({"text": short_name(str(poi.get("name") or "").strip(), poi.get("description")), "lat": round(at[0], 5), "lon": round(at[1], 5)})
    # Two unnamed controls are two, at different places.
    return list({(c["text"], c["lat"], c["lon"]) if c["text"] == UNNAMED else c["text"]: c for c in reversed(lost)}.values())[::-1]


def _new_icons(original: dict, copy: dict, along: np.ndarray) -> list[dict]:
    """Points of interest of the copy where the original has none."""
    before = [(p["lat"], p["lon"]) for p in _icons(original)]
    lat, lon = (np.array([p[k] for p in copy["track_points"]], dtype=float) for k in ("y", "x"))
    new = [p for p in _icons(copy) if not any(haversine_m(p["lat"], p["lon"], *b) < SAME_ICON_M for b in before)]
    out = [{**p, "at_m": round(float(along[int(haversine_m(p["lat"], p["lon"], lat, lon).argmin())]), 1)} for p in new]
    return sorted(out, key=lambda p: p["at_m"])


def changes(original: dict, original_id: str, copy: dict, copy_id: str) -> dict:
    if original_id == copy_id:
        raise InputError("that is the same route twice. Add the link of the original")
    old, new = original["track_points"], copy["track_points"]
    old_along, new_along = shown_along(old), shown_along(new)
    diff = track_diff(old, new, old_along, new_along)
    length = float(new_along[-1])
    ctrls = controls(copy, new_along)

    def section(n: int, s: Section) -> dict:
        return {
            "n": n, "from_m": round(s.new_from, 1), "to_m": round(s.new_to, 1),
            "original_from_m": round(s.old_from, 1), "original_to_m": round(s.old_to, 1),
            "line": _latlon(_section(new, new_along, s.new_from, s.new_to)),
            "original_line": _latlon(_section(old, old_along, s.old_from, s.old_to)),
            "near": _near(s.new_from, length, ctrls),
        }

    was, now = _cues(original, old_along), _cues(copy, new_along)
    pairs = _pair(was, now, [diff.new_place(c["at_m"]) for c in was])
    kept = {j: was[i] for i, j in pairs.items()}
    removed = [c for i, c in enumerate(was) if i not in pairs]
    reworded = {j for j, c in kept.items() if (c["text"], c["type"]) != (now[j]["text"], now[j]["type"])}
    for c in (*was, *now):
        del c["by_hand"]
    ends = [m for s in diff.sections for m in (s.new_from, s.new_to)]
    return {
        "copy": route_summary(copy, copy_id, new_along), "original": route_summary(original, original_id, old_along),
        # RideWithGPS has more kinds, for followers and members.  The page only names these two.
        "visibility": copy.get("visibility") if copy.get("visibility") in ("public", "private") else None,
        "editable": original_of(copy) not in (None, copy_id),  # see edits.py
        "sections": [section(n, s) for n, s in enumerate(diff.sections, 1)],
        "cues": now,
        "new_cues": [c for j, c in enumerate(now) if j not in kept],
        "edited_cues": [{**now[j], "was": kept[j]["text"]} for j in sorted(reworded)],
        "check_cues": [c for j, c in enumerate(now)
                       if j in kept and j not in reworded and any(abs(c["at_m"] - m) <= AT_CHANGE_M for m in ends)],
        "removed_cues": removed,
        "new_icons": _new_icons(original, copy, new_along),
        "no_cues": bool(was) and not now,
        "lost_controls": _lost_controls(original, copy, removed) if now or not was else [],
    }
