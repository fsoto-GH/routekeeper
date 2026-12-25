"""Parse a rider's GPX/FIT files and clean them for matching.

Cleaning:
  * merge several files for one ride and order them by time,
  * split at time gaps, position jumps and FIT timer stops,
  * drop GPS spikes (impossible speed),
  * collapse stops (rider stationary within a small radius),
  * downsample to an even-ish spacing.
"""
from __future__ import annotations

import io
import math
import struct
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Iterable, Optional
from xml.etree import ElementTree

import numpy as np

from .core import EARTH_R, Fix, InputError
from .fit import Unusual, read_points

SEMICIRCLE_TO_DEG = 180.0 / 2**31
FIT_EPOCH = datetime(1989, 12, 31, tzinfo=timezone.utc)
FIT_CLOCK_SET = 0x10000000  # smaller times count from when the device was switched on
TOO_MANY = "that ride has too many points to compare"


@dataclass
class CleanOptions:
    gap_s: float = 120.0          # time gap that splits the ride
    jump_m: float = 500.0         # position jump that splits the ride
    resume_m: float = 150.0       # a pause that resumes this close is a stop, not a gap
    max_speed_ms: float = 30.0    # faster than this between fixes = spike
    stop_radius_m: float = 15.0   # stationary if within this radius...
    stop_min_s: float = 60.0      # ...for at least this long
    spacing_m: float = 25.0       # downsample spacing
    min_segment_m: float = 50.0   # drop segments shorter than this


@dataclass
class CleanRide:
    """Cleaned ride: a list of segments, each an (n, 2) array of lat/lon."""

    segments: list[np.ndarray]
    stats: dict = field(default_factory=dict)

    @property
    def n_points(self) -> int:
        return sum(len(s) for s in self.segments)


# ── Parsing ──────────────────────────────────────────────────────────────────

def _gpx_time(text: str) -> Optional[datetime]:
    """GPX times are UTC, but some files leave the zone off."""
    try:
        t = datetime.fromisoformat(text.strip())
    except ValueError:
        return None
    return t.replace(tzinfo=timezone.utc) if t.tzinfo is None else t


class _GpxReader:
    """XML parser target that keeps only the points, never the document.

    Uploads come from strangers.  gpxpy is not used because small crafted files
    can stall it for minutes, and a DOCTYPE is refused because it can expand a
    small file into a huge one.
    """

    def __init__(self, max_points: Optional[int]):
        self.tracks: list[list[Fix]] = []
        self.routes: list[list[Fix]] = []
        self._max, self._count = max_points, 0
        self._into: list[list[Fix]] = self.tracks
        self._at: Optional[tuple[float, float]] = None
        self._time: Optional[datetime] = None
        self._ele: Optional[float] = None
        self._text: Optional[list[str]] = None

    def doctype(self, *_) -> None:
        raise InputError("a GPX file must not contain a DOCTYPE")

    def start(self, tag: str, attrib: dict) -> None:
        name = tag.rsplit("}", 1)[-1]
        self._text = None
        if name in ("trkseg", "rte"):
            self._into = self.tracks if name == "trkseg" else self.routes
            self._into.append([])
        elif name in ("trkpt", "rtept"):
            self._at = float(attrib["lat"]), float(attrib["lon"])
            self._time = self._ele = None
        elif self._at is not None and name in ("time", "ele"):
            self._text = []

    def data(self, text: str) -> None:
        if self._text is not None:
            self._text.append(text)

    def end(self, tag: str) -> None:
        name = tag.rsplit("}", 1)[-1]
        if self._text is not None:
            text, self._text = "".join(self._text), None
            if name == "time":
                self._time = _gpx_time(text)
            elif name == "ele":
                try:
                    self._ele = float(text)
                except ValueError:
                    self._ele = None
        elif name in ("trkpt", "rtept") and self._at is not None:
            self._count += 1
            if self._max and self._count > self._max:
                raise InputError(TOO_MANY)
            if self._into:
                self._into[-1].append(Fix(*self._at, self._time, self._ele))
            self._at = None

    def close(self) -> list[list[Fix]]:
        return [s for s in self.tracks if s] or [s for s in self.routes if s]


def parse_gpx(data: bytes | str, max_points: Optional[int] = None) -> list[list[Fix]]:
    """Track segments from a GPX file.  Falls back to <rte> if there is no <trk>."""
    parser = ElementTree.XMLParser(target=_GpxReader(max_points))
    parser.feed(data)
    return parser.close()


def parse_fit(data: bytes, max_points: Optional[int] = None) -> list[list[Fix]]:
    """Record messages from a FIT activity, split at timer stop events."""
    try:
        return _parse_plain_fit(data, max_points)
    except (Unusual, struct.error, IndexError, ValueError) as e:
        if isinstance(e, InputError):
            raise
    return _parse_any_fit(data, max_points)


def _parse_plain_fit(data: bytes, max_points: Optional[int]) -> list[list[Fix]]:
    segments: list[list[Fix]] = [[]]
    count = 0
    for p in read_points(data):
        if p is None:
            segments.append([])
            continue
        count += 1
        if max_points and count > max_points:
            raise InputError(TOO_MANY)
        when = FIT_EPOCH + timedelta(seconds=p.time) if p.time is not None and p.time >= FIT_CLOCK_SET else None
        segments[-1].append(Fix(p.lat * SEMICIRCLE_TO_DEG, p.lon * SEMICIRCLE_TO_DEG, when,
                                None if p.altitude is None else p.altitude / 5 - 500))
    return [s for s in segments if s]


def _parse_any_fit(data: bytes, max_points: Optional[int]) -> list[list[Fix]]:
    """The same with a complete FIT library, which is slower."""
    import fitdecode

    segments: list[list[Fix]] = []
    current: list[Fix] = []
    count = 0
    with fitdecode.FitReader(io.BytesIO(data)) as fit:
        for frame in fit:
            if frame.frame_type != fitdecode.FIT_FRAME_DATA:
                continue
            if frame.name == "event":
                event = frame.get_value("event", fallback=None)
                etype = frame.get_value("event_type", fallback=None)
                if event == "timer" and etype in ("stop", "stop_all", "stop_disable", "stop_disable_all"):
                    if current:
                        segments.append(current)
                        current = []
            elif frame.name == "record":
                lat = frame.get_value("position_lat", fallback=None)
                lon = frame.get_value("position_long", fallback=None)
                if lat is None or lon is None:
                    continue
                count += 1
                if max_points and count > max_points:
                    raise InputError(TOO_MANY)
                when = frame.get_value("timestamp", fallback=None)
                ele = frame.get_value("enhanced_altitude", fallback=None)
                if ele is None:
                    ele = frame.get_value("altitude", fallback=None)
                current.append(
                    Fix(
                        lat * SEMICIRCLE_TO_DEG,
                        lon * SEMICIRCLE_TO_DEG,
                        when if isinstance(when, datetime) else None,  # a number if the clock was never set
                        ele,
                    )
                )
    if current:
        segments.append(current)
    return segments


def parse_file(data: bytes, filename: str, max_points: Optional[int] = None) -> list[list[Fix]]:
    name = filename.lower()
    if name.endswith(".fit"):
        return parse_fit(data, max_points)
    if name.endswith(".gpx"):
        return parse_gpx(data, max_points)
    raise InputError(f"{filename} is not a GPX or FIT file")


# ── Cleaning ─────────────────────────────────────────────────────────────────

def _dist(a: Fix, b: Fix) -> float:
    """core.haversine_m for one pair of points, where plain math is over ten times faster than numpy."""
    p1, p2 = math.radians(a.lat), math.radians(b.lat)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b.lon - a.lon) / 2) ** 2
    return 2 * EARTH_R * math.asin(math.sqrt(min(h, 1.0)))


def _dt(a: Fix, b: Fix) -> Optional[float]:
    if a.time is None or b.time is None:
        return None
    return (b.time - a.time).total_seconds()


def _drop_spikes(pts: list[Fix], opt: CleanOptions, stats: dict) -> list[Fix]:
    out: list[Fix] = []
    sure = False  # whether the last point kept fits with one before it
    for p in pts:
        if out:
            dt = _dt(out[-1], p)
            d = _dist(out[-1], p)
            # Only judge speed over short intervals; long gaps are splits, not spikes.
            if dt is not None and 0 < dt <= opt.gap_s and d / dt > opt.max_speed_ms:
                stats["spikes"] += 1
                if not sure:
                    out[-1] = p  # a first point is often the wrong one, before the GPS has settled
                continue
            if dt == 0 and d > opt.stop_radius_m:
                stats["spikes"] += 1
                continue
            sure = dt is None or dt <= opt.gap_s
        out.append(p)
    return out


def _split(pts: list[Fix], opt: CleanOptions, stats: dict) -> list[list[Fix]]:
    parts: list[list[Fix]] = []
    cur: list[Fix] = []
    for p in pts:
        if cur:
            dt = _dt(cur[-1], p)
            if (dt is not None and dt > opt.gap_s) or _dist(cur[-1], p) > opt.jump_m:
                parts.append(cur)
                cur = []
                stats["splits"] += 1
        cur.append(p)
    if cur:
        parts.append(cur)
    return parts


def _join_pauses(parts: list[list[Fix]], opt: CleanOptions, stats: dict) -> list[list[Fix]]:
    """Rejoin parts where the rider resumed about where they paused.

    Auto-pause, a photo stop or a cafe must not cut a detour in two.
    """
    out: list[list[Fix]] = []
    for part in parts:
        if out and _dist(out[-1][-1], part[0]) <= opt.resume_m:
            out[-1].extend(part)
            stats["pauses"] += 1
        else:
            out.append(part)
    return out


def _thin(pts: list[Fix]) -> list[Fix]:
    """About one timed point per second, so the search for stops has a bounded window."""
    out = [pts[0]]
    for p in pts[1:]:
        dt = _dt(out[-1], p)
        if dt is None or not 0 <= dt < 0.9:
            out.append(p)
    return out


def _collapse_stops(pts: list[Fix], opt: CleanOptions, stats: dict) -> list[Fix]:
    if not pts or pts[0].time is None:
        return pts
    pts = _thin(pts)
    out: list[Fix] = []
    i, n = 0, len(pts)
    while i < n:
        j = i
        while j + 1 < n and _dist(pts[i], pts[j + 1]) <= opt.stop_radius_m and (_dt(pts[j], pts[j + 1]) or 0) > 0:
            j += 1
        dt = _dt(pts[i], pts[j])
        if j > i and dt is not None and dt >= opt.stop_min_s:
            out.append(pts[i])
            stats["stops"] += 1
            stats["stopped_s"] += dt
            i = j + 1
        else:
            out.append(pts[i])
            i += 1
    return out


def _downsample(pts: list[Fix], spacing: float) -> list[Fix]:
    if len(pts) < 3:
        return pts
    out = [pts[0]]
    for p in pts[1:-1]:
        if _dist(out[-1], p) >= spacing:
            out.append(p)
    if _dist(out[-1], pts[-1]) > 0:
        out.append(pts[-1])
    return out


def _length(pts: list[Fix]) -> float:
    return sum(_dist(a, b) for a, b in zip(pts, pts[1:]))


def _without_overlap(segments: list[list[Fix]]) -> list[list[Fix]]:
    """Only what comes after the part before it, because a ride recorded twice was not ridden twice."""
    out: list[list[Fix]] = []
    for seg in segments:
        end = out[-1][-1].time if out else None
        rest = [p for p in seg if end is None or p.time is None or p.time > end]
        if rest:
            out.append(rest)
    return out


def clean_ride(files: Iterable[list[list[Fix]]], options: Optional[CleanOptions] = None) -> CleanRide:
    """Clean one ride made of one or more parsed files."""
    opt = options or CleanOptions()
    stats = {"points_in": 0, "spikes": 0, "splits": 0, "pauses": 0, "stops": 0, "stopped_s": 0.0}

    raw_segments = [seg for segs in files for seg in segs if seg]
    stats["points_in"] = sum(len(s) for s in raw_segments)
    if raw_segments and all(s[0].time is not None for s in raw_segments):
        raw_segments.sort(key=lambda s: s[0].time)
        raw_segments = _without_overlap(raw_segments)

    parts = [part for seg in raw_segments for part in _split(_drop_spikes(seg, opt, stats), opt, stats)]
    segments: list[np.ndarray] = []
    for part in _join_pauses(parts, opt, stats):
        part = _downsample(_collapse_stops(part, opt, stats), opt.spacing_m)
        if len(part) >= 2 and _length(part) >= opt.min_segment_m:
            segments.append(np.array([[p.lat, p.lon] for p in part]))

    stats["points_out"] = sum(len(s) for s in segments)
    stats["segments"] = len(segments)
    return CleanRide(segments=segments, stats=stats)
