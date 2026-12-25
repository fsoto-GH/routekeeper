"""Carry a route's cues over to a spliced track.

* Cues on kept vertices move to their new index; their text, type and the
  `_e` (hand-edited) flag are unchanged.
* Cues on removed vertices are dropped and listed for the RBA.
* Draft turn cues are generated for each inserted section from bearing
  changes; they are flagged `draft` and must be reviewed before publishing.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional, Sequence

import numpy as np

from .core import LocalProjection, bearing_deg, cumulative, point_at, resample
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


NEAR_POINT_M = 15.0


def point_for(along: np.ndarray, at_m: float) -> int:
    """The point of the line for a cue at a distance.  Between points, the one before is taken: early beats late."""
    i = int(np.abs(along - at_m).argmin())
    return i if abs(along[i] - at_m) <= NEAR_POINT_M else max(0, int(np.searchsorted(along, at_m, side="right")) - 1)


BACK = 300.0          # "degrees" from here on mean that the line goes back the way it came
BACK_WITHIN_M = 15.0


def _turns(xy: np.ndarray, window_m: float = 50.0, min_deg: float = 45.0, merge_m: float = 40.0):
    """(along, signed degrees) of turns along a polyline. Negative = left, BACK or more = turning around.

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
        gap = float(np.hypot(*(pts[k - step] - pts[k + step])))
        if gap < BACK_WITHIN_M:
            delta = BACK + BACK_WITHIN_M - gap  # the most where it really turns
        if abs(delta) >= min_deg:
            out.append((float(along[k]), float(delta)))
    # Keep the strongest point of each cluster.
    merged: list[tuple[float, float]] = []
    for a, d in out:
        # Around the place where it turns back, the direction is anybody's guess.
        back = merged and max(d, merged[-1][1]) >= BACK and a - merged[-1][0] <= window_m + 10.0
        if merged and (back or a - merged[-1][0] <= merge_m and np.sign(d) == np.sign(merged[-1][1])):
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


def _bursts(turns: list[tuple[float, float]], near_m: float = 60.0) -> list[list[tuple[float, float]]]:
    """Three or more turns in quick succession are usually a car park or a path
    junction, where one cue is more use than a string of guesses."""
    runs: list[list[tuple[float, float]]] = []
    for turn in turns:
        if runs and turn[0] - runs[-1][-1][0] <= near_m:
            runs[-1].append(turn)
        else:
            runs.append([turn])
    return [g for run in runs for g in ([run] if len(run) >= 3 else [[t] for t in run])]


# (from, to, name): the roads along a change, in metres along the new line from where the change starts.  They can begin
# before it and go on after it, where it joins the route.
Names = Sequence[tuple[float, float, str]]

_PHRASES = {"Left": "Turn left", "Right": "Turn right", "Slight Left": "Slight left", "Slight Right": "Slight right",
            "Sharp Left": "Turn sharp left", "Sharp Right": "Turn sharp right"}


def road_at(names: Names, a: float, b: float) -> Optional[str]:
    """The road that takes up at least half of a stretch."""
    lengths: dict[str, float] = {}
    for start, end, name in names:
        if min(b, end) > max(a, start):
            lengths[name] = lengths.get(name, 0.0) + min(b, end) - max(a, start)
    best = max(lengths, key=lengths.__getitem__, default=None)
    return best if best is not None and lengths[best] >= (b - a) / 2 else None


def _turn_text(kind: str, at: float, names: Names) -> str:
    road = road_at(names, at + 10, at + 90)
    if road is None:
        return f"{kind} (check road name)"
    return f"{_PHRASES[kind]} {'to stay on' if road == road_at(names, at - 90, at - 10) else 'onto'} {road}"


def _burst_text(turns: Sequence[float], names: Names) -> str:
    """Turns close together: name the road they lead to, which is what a rider looks for."""
    road = road_at(names, turns[-1] + 10, turns[-1] + 90)
    return f"{len(turns)} turns close together" + (f" to {road}" if road else " (check road names)")


def draft_cues(splice: Splice, margin_m: float = 60.0, names: Sequence[Names] = ()) -> list[dict]:
    """`names` are the roads along each change, in the order of `splice.changed`."""
    track = splice.track
    if not splice.changed:
        return []
    lat = np.array([p["y"] for p in track])
    lon = np.array([p["x"] for p in track])
    proj = LocalProjection.around(lat, lon)
    xy = proj.to_xy(lat, lon)
    along = cumulative(xy)
    real = np.array([p["d"] for p in track], dtype=float)  # names are in real metres, which the plane is not quite
    drafts = []
    for n, (lo, hi) in enumerate(splice.changed):
        roads = names[n] if n < len(names) else ()
        # From where it leaves the route, which can be well before its first new point.
        a0 = max(0.0, along[splice.begins[n]] - margin_m)
        a1 = min(along[-1], along[hi] + margin_m)
        # Cut at exact distances: the points of a route can be further apart than the margin.
        inside = xy[(along > a0) & (along < a1)]
        part = np.vstack([point_at(xy, along, a0), inside, point_at(xy, along, a1)])
        for group in _bursts(_turns(part)):
            i = int(np.argmin(np.abs(along - (a0 + group[0][0]))))
            places = [float(np.interp(a0 + at, along, real)) - real[splice.begins[n]] for at, _ in group]
            road = road_at(roads, places[-1] + 10, places[-1] + 90)
            if len(group) > 1:
                t, text = "Generic", _burst_text(places, roads)
            elif group[0][1] >= BACK:
                t, text = "Generic", "Turn around"
            else:
                t = TURN_TYPES[_label(group[0][1])]
                text = _turn_text(t, places[0], roads)
            draft = {
                "i": i, "x": track[i]["x"], "y": track[i]["y"], "d": track[i]["d"],
                "t": t, "n": text, "draft": True, "road": road,
            }
            # Two changes that meet at a turn both find it. The second knows better where it leads.
            if drafts and _side(t) and _side(t) == _side(drafts[-1]["t"]) and abs(draft["d"] - drafts[-1]["d"]) < SAME_TURN_M:
                if road or not drafts[-1]["road"]:
                    drafts[-1] = draft
                continue
            drafts.append(draft)
    return drafts


SAME_TURN_M = 25.0
EARLY_CUE_M = 60.0   # a cue can be this far from its turn, if it names the road
_COMMON = {"turn", "left", "right", "slight", "sharp", "onto", "stay", "keep", "continue", "toward", "towards", "the", "and",
           "north", "south", "east", "west", "street", "road", "avenue", "drive", "lane", "boulevard", "court", "place",
           "highway", "route", "county", "state", "trail", "path", "ave", "blvd", "hwy", "rte"}


def _side(kind: object) -> Optional[str]:
    last = str(kind or "").lower().split()[-1:]
    return last[0] if last and last[0] in ("left", "right") else None


def _words(text: object) -> set[str]:
    return {w for w in re.findall(r"[^\W_]{2,}", str(text or "").lower()) if w not in _COMMON and w not in ("st", "rd", "dr", "ln", "ct", "pl", "to", "on")}


def _has_cue(draft: dict, kept: Sequence[dict]) -> bool:
    """Whether a kept cue is about this same turn. When unsure it is not: an extra cue is easy to see and
    remove, and a missing one is not."""
    side, road = _side(draft["t"]), draft["road"]
    if side is None:
        return False
    for k in kept:
        away = abs(k["d"] - draft["d"])
        if _side(k.get("t")) == side and (
                away < SAME_TURN_M and not road or away < EARLY_CUE_M and road and _words(road) & _words(k.get("n"))):
            return True
    return False


def remap_cues(course_points: Sequence[dict], old_track: Sequence[dict], splice: Splice,
               with_drafts: bool = True, names: Sequence[Names] = ()) -> CueRemap:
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
    drafts = draft_cues(splice, names=names) if with_drafts else []
    drafts = [d for d in drafts if not _has_cue(d, kept)]
    cues = sorted(kept + drafts, key=lambda c: c["i"])
    return CueRemap(cues, dropped, drafts)


def for_rwgps(cues: Sequence[dict]) -> list[dict]:
    """Strip local-only keys before a PUT of course_points."""
    allowed = {"x", "y", "d", "i", "t", "n", "description", "_e"}
    return [{k: v for k, v in c.items() if k in allowed} for c in cues]
