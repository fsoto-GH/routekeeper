"""Change cues of a copy, on RideWithGPS.

This is the only code that changes a route that was already there, so it refuses
every route that does not say it is a copy made here.  It reads the copy first and
sends all its cues back, so edits made on RideWithGPS in the meantime stay.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Sequence

import numpy as np

from ..geo.core import InputError, haversine_m
from ..geo.cues import TURN_TYPES, for_rwgps
from ..rwgps import RwgpsClient, RwgpsError
from .changes import cue_ids, original_of, shown_along
from .copy import RouteChanged
from .work import checked_route

TYPES = {"Straight", "Generic", "Danger", "Food", *TURN_TYPES.values()}
SAME_PLACE_M = 60.0   # a new cue has to be on the line where the visitor saw it
NEAR_POINT_M = 15.0


@dataclass
class Edit:
    cue: str                      # from cue_ids
    text: Optional[str] = None    # None: take the cue out
    type: str = ""                # the arrow


@dataclass
class NewCue:
    at_m: float                   # as RideWithGPS shows distances
    lat: float
    lon: float
    text: str
    type: str


def placed(track: Sequence[dict], new: Sequence[NewCue]) -> list[dict]:
    """A cue sits on a point of the line.  Between points, the one before is taken: early beats late."""
    along = shown_along(track)
    lat, lon = (np.array([p[k] for p in track], dtype=float) for k in ("y", "x"))
    out = []
    for c in new:
        if c.type not in TYPES:
            raise InputError("that kind of cue is not known")
        if haversine_m(float(np.interp(c.at_m, along, lat)), float(np.interp(c.at_m, along, lon)), c.lat, c.lon) > SAME_PLACE_M:
            raise RouteChanged("The line of the copy was changed on RideWithGPS in the meantime, so nothing was saved. "
                               "Remove the cues you added and place them again.")
        i = int(np.abs(along - c.at_m).argmin())
        if abs(along[i] - c.at_m) > NEAR_POINT_M:
            i = max(0, int(np.searchsorted(along, c.at_m, side="right")) - 1)
        out.append({"i": i, "x": float(lon[i]), "y": float(lat[i]), "d": round(float(along[i]), 1),
                    "t": c.type, "n": c.text, "_e": 1})
    return out


def edited(cues: Sequence[dict], ids: Sequence[str], edits: Sequence[Edit]) -> list[dict]:
    wanted = {e.cue: e for e in edits}
    if len(wanted) != len(edits):
        raise InputError("a cue can only be changed once")
    if not wanted.keys() <= set(ids):
        raise RouteChanged("Some of these cues were changed on RideWithGPS in the meantime, so nothing was saved.")
    out = []
    for cue, id_ in zip(cues, ids):
        e = wanted.get(id_)
        if e is None:
            out.append(cue)
        elif e.text is not None:
            if e.type != cue.get("t") and e.type not in TYPES:
                raise InputError("that kind of cue is not known")
            out.append({**cue, "n": e.text, "t": e.type, "_e": 1})  # _e: RideWithGPS's mark for edited by hand
    return out


def save_cues(client: RwgpsClient, copy_id: str, edits: Sequence[Edit], new: Sequence[NewCue] = ()) -> None:
    copy = checked_route(client.route(copy_id))
    if original_of(copy) in (None, copy_id):
        raise InputError("cues can only be changed here on a copy that routekeeper made")
    cues = edited(copy.get("course_points") or [], cue_ids(copy), edits)
    if new:
        cues = sorted([*cues, *placed(copy["track_points"], new)], key=lambda c: c["i"] if isinstance(c.get("i"), int) else 0)
    cues = for_rwgps(cues)
    try:
        after = client.update_route(copy_id, course_points=cues)
        stored = after["course_points"] if "course_points" in after else client.route(copy_id).get("course_points")
    except RwgpsError as e:
        if e.status in (403, 404):
            raise RwgpsError("this RideWithGPS account cannot change that copy", 403) from e
        if e.status >= 500:
            raise RwgpsError("RideWithGPS did not answer, so the changes may or may not be saved", 504) from e
        raise
    kept = {(c.get("t"), c.get("n")) for c in stored or []}
    if len(stored or []) != len(cues) or any(e.text is not None and (e.type, e.text) not in kept for e in (*edits, *new)):
        raise RwgpsError("RideWithGPS did not store the cues as they were sent. Look at the cue sheet there", 502)
