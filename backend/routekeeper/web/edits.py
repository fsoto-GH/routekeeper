"""Change cues of a copy, on RideWithGPS.

This is the only code that changes a route that was already there, so it refuses
every route that does not say it is a copy made here.  It reads the copy first and
sends all its cues back, so edits made on RideWithGPS in the meantime stay.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Sequence

from ..geo.core import InputError
from ..geo.cues import TURN_TYPES, for_rwgps
from ..rwgps import RwgpsClient, RwgpsError
from .changes import cue_ids, original_of
from .copy import RouteChanged
from .work import checked_route

TYPES = {"Straight", "Generic", *TURN_TYPES.values()}


@dataclass
class Edit:
    cue: str                      # from cue_ids
    text: Optional[str] = None    # None: take the cue out
    type: str = ""                # the arrow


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


def save_cues(client: RwgpsClient, copy_id: str, edits: Sequence[Edit]) -> None:
    copy = checked_route(client.route(copy_id))
    if original_of(copy) in (None, copy_id):
        raise InputError("cues can only be changed here on a copy that routekeeper made")
    cues = for_rwgps(edited(copy.get("course_points") or [], cue_ids(copy), edits))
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
    if len(stored or []) != len(cues) or any(e.text is not None and (e.type, e.text) not in kept for e in edits):
        raise RwgpsError("RideWithGPS did not store the cues as they were sent. Look at the cue sheet there", 502)
