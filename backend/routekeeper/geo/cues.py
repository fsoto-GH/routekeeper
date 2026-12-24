"""Carry a route's cues over to a spliced track.

* Cues on kept vertices move to their new index; their text, type and the
  `_e` (hand-edited) flag are unchanged.
* Cues on removed vertices are dropped and listed for the RBA.
* Draft turn cues are generated for each inserted section from bearing
  changes; they are flagged `draft` and must be reviewed before publishing.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional, Sequence

import numpy as np

from .core import LocalProjection, bearing_deg, cumulative, resample
from .splice import Splice

# Cue types written for drafts.  RwGPS stored Left, Slight Left and Sharp Right
# unchanged in the Phase 0 spike; the rest follow the same naming.
TURN_TYPES = {
    ("left", "slight"): "Slight Left", ("left", "turn"): "Left", ("left", "sharp"): "Sharp Left",
    ("right", "slight"): "Slight Right", ("right", "turn"): "Right", ("right", "sharp"): "Sharp Right",
}


@dataclass
class CueRemap:
    cues: list[dict]                                  # kept + drafts, ordered by index
    dropped: list[dict] = field(default_factory=list)
    drafts: list[dict] = field(default_factory=list)


def _nearest_vertex(track: Sequence[dict], x: float, y: float) -> int:
    lon = np.array([p["x"] for p in track])
    lat = np.array([p["y"] for p in track])
    return int(np.argmin((lon - x) ** 2 + (lat - y) ** 2))


def _turns(xy: np.ndarray, window_m: float = 50.0, min_deg: float = 45.0, merge_m: float = 40.0):
    """(along, signed degrees) of turns along a polyline. Negative = left.

    A 50 m window and 45 degree minimum keep raw-GPS jitter from producing
    false turns (checked against 4 m noise in tests); snapped paths are cleaner.
    """
    pts, along = resample(xy, 5.0)
    if along[-1] < 2 * window_m:
        return []
    step = int(round(window_m / 5.0))
    out = []
    for k in range(step, len(pts) - step):
        b_in = bearing_deg(pts[k - step], pts[k])
        b_out = bearing_deg(pts[k], pts[k + step])
        delta = ((b_out - b_in + 540.0) % 360.0) - 180.0
        if abs(delta) >= min_deg:
            out.append((float(along[k]), float(delta)))
    # Keep the strongest point of each cluster.
    merged: list[tuple[float, float]] = []
    for a, d in out:
        if merged and a - merged[-1][0] <= merge_m and np.sign(d) == np.sign(merged[-1][1]):
            if abs(d) > abs(merged[-1][1]):
                merged[-1] = (a, d)
        else:
            merged.append((a, d))
    return merged


def _label(delta: float) -> tuple[str, str]:
    side = "left" if delta < 0 else "right"
    mag = abs(delta)
    strength = "slight" if mag < 60 else "turn" if mag < 120 else "sharp"
    return side, strength


def draft_cues(splice: Splice, margin_m: float = 60.0) -> list[dict]:
    track = splice.track
    if not splice.changed:
        return []
    lat = np.array([p["y"] for p in track])
    lon = np.array([p["x"] for p in track])
    proj = LocalProjection.around(lat, lon)
    xy = proj.to_xy(lat, lon)
    along = cumulative(xy)
    drafts = []
    for lo, hi in splice.changed:
        a0 = max(0.0, along[lo] - margin_m)
        a1 = min(along[-1], along[hi] + margin_m)
        sel = np.flatnonzero((along >= a0) & (along <= a1))
        if len(sel) < 2:
            continue
        for a, delta in _turns(xy[sel]):
            target = a0 + a
            i = int(sel[np.argmin(np.abs(along[sel] - target))])
            side, strength = _label(delta)
            t = TURN_TYPES[(side, strength)]
            drafts.append({
                "i": i, "x": track[i]["x"], "y": track[i]["y"], "d": track[i]["d"],
                "t": t, "n": f"{t} (detour - check road name)", "draft": True,
            })
    return drafts


def remap_cues(course_points: Sequence[dict], old_track: Sequence[dict], splice: Splice,
               with_drafts: bool = True) -> CueRemap:
    kept, dropped = [], []
    for cue in course_points:
        i: Optional[int] = cue.get("i")
        if i is None or not (0 <= i < len(old_track)):
            i = _nearest_vertex(old_track, cue["x"], cue["y"])
        j = splice.old_to_new[i]
        if j is None:
            dropped.append(dict(cue))
            continue
        c = dict(cue)
        p = splice.track[j]
        c.update(i=j, x=p["x"], y=p["y"], d=p["d"])
        kept.append(c)
    drafts = draft_cues(splice) if with_drafts else []
    cues = sorted(kept + drafts, key=lambda c: c["i"])
    return CueRemap(cues, dropped, drafts)


def for_rwgps(cues: Sequence[dict]) -> list[dict]:
    """Strip local-only keys before a PUT of course_points."""
    allowed = {"x", "y", "d", "i", "t", "n", "description", "_e"}
    return [{k: v for k, v in c.items() if k in allowed} for c in cues]
