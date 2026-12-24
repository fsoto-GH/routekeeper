"""The fast FIT reader must give what the full library gives, or step aside for it."""
import struct
import warnings
from datetime import datetime, timezone

import pytest

from routekeeper.geo import clean
from routekeeper.geo.core import InputError
from routekeeper.geo.fit import Unusual, read_points

T = 1_150_000_000  # June 2026 in FIT seconds
SEMI = 2**31 / 180
POSITION = [(253, 4, 0x86), (0, 4, 0x85), (1, 4, 0x85)]


class Fit:
    """Writes a FIT file message by message."""

    def __init__(self, endian="<"):
        self.e, self.body = endian, b""

    def define(self, local, message, fields, extra=()):
        self.body += struct.pack(self.e + "BBBHB", 0x40 | (0x20 if extra else 0) | local, 0, self.e == ">", message, len(fields))
        self.body += b"".join(bytes(f) for f in fields)
        if extra:
            self.body += bytes([len(extra)]) + b"".join(bytes(f) for f in extra)
        return self

    def add(self, local, form, *values):
        self.body += bytes([local]) + struct.pack(self.e + form, *values)
        return self

    def file(self):
        head = struct.pack("<BBHI4s", 14, 0x20, 2132, len(self.body), b".FIT") + b"\0\0"
        return head + self.body + b"\0\0"


def at(k):
    return int((41.9 + k * 1e-4) * SEMI), int(-87.7 * SEMI)


def simple(endian="<", n=6):
    f = Fit(endian).define(0, 0, [(0, 1, 0)]).add(0, "B", 4).define(1, 20, POSITION)
    for k in range(n):
        f.add(1, "Iii", T + k, *at(k))
    return f


def both(data):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return clean._parse_plain_fit(data, None), clean._parse_any_fit(data, None)


@pytest.mark.parametrize("endian", ["<", ">"])
def test_plain_files_read_the_same_as_with_the_library(endian):
    f = simple(endian)
    # Pauses, other events, no position, no time, a clock that was never set.
    f.define(2, 21, [(253, 4, 0x86), (0, 1, 0), (1, 1, 0)])
    for event, kind in [(0, 4), (0, 0), (9, 4), (0, 1)]:
        f.add(2, "IBB", T + 10, event, kind).add(1, "Iii", T + 11, *at(11))
    f.add(1, "Iii", T + 12, 0x7FFFFFFF, 0x7FFFFFFF).add(1, "Iii", 0xFFFFFFFF, *at(13)).add(1, "Iii", 500, *at(14))
    # Other sensors, altitudes, an app's own field, and the same number defined again.
    f.define(1, 20, [(3, 1, 2), (78, 4, 0x86), *POSITION, (2, 2, 0x84)], extra=[(0, 2, 0)])
    f.add(1, "BIIiiHH", 120, 3600, T + 20, *at(20), 3500, 7).add(1, "BIIiiHH", 120, 0xFFFFFFFF, T + 21, *at(21), 0xFFFF, 7)
    fast, full = both(f.file())
    assert fast == full
    assert [len(s) for s in fast] == [6, 3, 5]
    assert fast[0][0].time == datetime(2026, 6, 10, 4, 26, 40, tzinfo=timezone.utc)
    assert [p.time is None for p in fast[-1]] == [False, True, True, False, False]
    assert (fast[-1][-2].ele, fast[-1][-1].ele) == (220, None)


def compressed_times():
    f = simple().define(2, 20, POSITION[1:])
    f.body += bytes([0x80 | 2 << 5 | 9]) + struct.pack("<ii", *at(9))
    return f.file()


@pytest.mark.parametrize("data, points", [
    (compressed_times(), 7),
    (simple().file() + simple().file(), 12),                                       # two files in one
    (simple().define(3, 20, [(0, 8, 0x8E), (1, 4, 0x85)]).file(), 6),               # a position of another type
])
def test_unusual_files_go_to_the_library(data, points):
    with pytest.raises(Unusual):
        list(read_points(data))
    assert sum(map(len, clean.parse_fit(data))) == points


def test_limits_and_broken_files():
    with pytest.raises(InputError):
        clean.parse_fit(simple(n=9).file(), max_points=8)
    assert clean.parse_fit(b"") == []
    for broken in (b"garbage", simple().file()[:-20], simple().file()[:40]):
        with pytest.raises(Unusual):
            list(read_points(broken))
        with pytest.raises(Exception):
            clean.parse_fit(broken)
