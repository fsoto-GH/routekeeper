"""A fast reader for the few things a comparison needs from a FIT activity.

A general FIT library decodes every field of every message, which took 4 s for
a 400 km ride.  This one takes only positions, times, altitudes and timer
events, and steps over the rest.  It knows the plain layout nearly every device
writes.  Anything else raises `Unusual`, and the caller uses the library.
"""
from __future__ import annotations

import struct
from typing import Iterator, NamedTuple, Optional

RECORD, EVENT = 20, 21
_SINT32, _UINT32, _UINT16, _ENUM = 0x85, 0x86, 0x84, 0x00
_NONE = {_SINT32: 0x7FFFFFFF, _UINT32: 0xFFFFFFFF, _UINT16: 0xFFFF, _ENUM: 0xFF}
_CODE = {_SINT32: "i", _UINT32: "I", _UINT16: "H", _ENUM: "B"}
_SIZE = {_SINT32: 4, _UINT32: 4, _UINT16: 2, _ENUM: 1}
# Message -> field number -> type it must have, in the order they are returned.
_WANTED = {
    RECORD: {0: _SINT32, 1: _SINT32, 253: _UINT32, 78: _UINT32, 2: _UINT16},  # lat, lon, time, two altitudes
    EVENT: {0: _ENUM, 1: _ENUM},                                             # event, event type
}
_TIMER, _STOPS = 0, {1, 4, 8, 9}  # stop, stop_all, stop_disable, stop_disable_all


class Unusual(Exception):
    """Not the plain layout this reader knows."""


class Point(NamedTuple):
    lat: int                  # semicircles
    lon: int
    time: Optional[int]       # seconds since the FIT epoch
    altitude: Optional[int]   # (metres + 500) * 5


class _Layout(NamedTuple):
    size: int
    message: int
    unpack: Optional[struct.Struct]   # reads the wanted fields, None if there are none
    order: list[Optional[int]]        # for each wanted field, its place in what `unpack` gives
    missing: list[int]                # for each wanted field, the value that means "no value"


def read_points(data: bytes) -> Iterator[Optional[Point]]:
    """The points of the ride in file order, with None where the timer was stopped."""
    if len(data) < 14 or data[8:12] != b".FIT" or data[0] not in (12, 14):
        raise Unusual("header")
    at, end = data[0], data[0] + int.from_bytes(data[4:8], "little")
    if end + 2 != len(data):
        raise Unusual("cut off, or several files in one")
    layouts: dict[int, _Layout] = {}
    while at < end:
        head = data[at]
        at += 1
        if head & 0x80:
            raise Unusual("compressed times")
        if head & 0x40:
            layouts[head & 0x0F], at = _layout(data, at, bool(head & 0x20))
            continue
        layout = layouts.get(head & 0x0F)
        if layout is None:
            raise Unusual("a message without a definition")
        start, at = at, at + layout.size
        if layout.unpack is None:
            continue
        if at > end:
            raise Unusual("cut off")
        raw = layout.unpack.unpack_from(data, start)
        values = [None if k is None or raw[k] == no else raw[k] for k, no in zip(layout.order, layout.missing)]
        if layout.message == EVENT:
            if values[0] == _TIMER and values[1] in _STOPS:
                yield None
        elif values[0] is not None and values[1] is not None:
            lat, lon, time, fine, coarse = values
            yield Point(lat, lon, time, coarse if fine is None else fine)
    if at != end:
        raise Unusual("cut off")


def _layout(data: bytes, at: int, has_extra: bool) -> tuple[_Layout, int]:
    endian = ">" if data[at + 1] else "<"
    message, count = struct.unpack_from(endian + "HB", data, at + 2)
    at += 5
    wanted = _WANTED.get(message, {})
    size, form, found = 0, endian, []
    for _ in range(count):
        number, length, kind = data[at : at + 3]
        at += 3
        size += length
        if number not in wanted:
            form += f"{length}x"
            continue
        if kind != wanted[number] or length != _SIZE[kind] or number in found:
            raise Unusual("a field of another type")
        form += _CODE[kind]
        found.append(number)
    if has_extra:  # fields added by apps, always after the normal ones
        extra = data[at]
        at += 1
        size += sum(data[at + 1 : at + 3 * extra : 3])
        at += 3 * extra
    order = [found.index(n) if n in found else None for n in wanted]
    return _Layout(size, message, struct.Struct(form) if found else None, order, [_NONE[k] for k in wanted.values()]), at
