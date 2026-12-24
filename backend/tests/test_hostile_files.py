"""Files made to stall or fill the server, and odd files that must not break it."""
import time
from datetime import datetime, timedelta, timezone

import pytest

from routekeeper.geo.clean import clean_ride, parse_gpx
from routekeeper.geo.core import Fix, InputError
from routekeeper.web.work import checked_route, crunch

from synth import L_ROUTE, ride, route_json

T = datetime(2026, 6, 1, 12, tzinfo=timezone.utc)


def quick(seconds=5):
    class Timer:
        def __enter__(self):
            self.t = time.perf_counter()

        def __exit__(self, *exc):
            assert exc[0] or time.perf_counter() - self.t < seconds
    return Timer()


def test_repeated_namespaces_do_not_stall():
    names = "".join(f' xmlns:a{i}="u{i}"' for i in range(20_000))
    with quick():
        assert parse_gpx(f'<gpx{names}><trk><trkseg><trkpt lat="1" lon="2"/></trkseg></trk></gpx>') == [[Fix(1.0, 2.0, None, None)]]


def test_doctype_is_refused():
    doc = '<!DOCTYPE gpx [<!ENTITY a "aaaaaaaaaa">]><gpx><trk><name>&a;</name></trk></gpx>'
    for data in (doc, doc.encode("utf-16")):
        with pytest.raises(InputError, match="DOCTYPE"):
            parse_gpx(data)


def test_points_are_counted_while_reading():
    data = "<gpx><trk><trkseg>" + '<trkpt lat="1" lon="1"/>' * 101 + "</trkseg></trk></gpx>"
    assert len(parse_gpx(data, 101)[0]) == 101
    with pytest.raises(InputError, match="too many points"):
        parse_gpx(data, 100)


def test_gpx_details_are_kept():
    data = ('\ufeff<gpx xmlns="http://www.topografix.com/GPX/1/1"><metadata><time>2020-01-01T00:00:00Z</time></metadata><trk><trkseg>'
            '<trkpt lat="1.5" lon="-2.5"><ele>10.5</ele><time>2026-06-01T12:00:00</time><extensions><hr>90</hr></extensions></trkpt>'
            '<trkpt lat="1.6" lon="-2.5"><ele>x</ele><time>nonsense</time></trkpt></trkseg></trk></gpx>').encode()
    assert parse_gpx(data) == [[Fix(1.5, -2.5, T, 10.5), Fix(1.6, -2.5, None, None)]]


@pytest.mark.parametrize("times", [
    lambda i: T,                                      # all at the same moment
    lambda i: T if i == 0 else None,                  # only the first point has a time
    lambda i: T - timedelta(seconds=i),               # running backwards
    lambda i: T + timedelta(milliseconds=i),          # a thousand a second
    lambda i: T + timedelta(seconds=121 * i),         # a pause after every point
])
def test_odd_times_do_not_stall(times):
    with quick():
        clean_ride([[[Fix(41.9, -87.7, times(i)) for i in range(20_000)]]])


def test_oversized_and_broken_routes():
    with pytest.raises(InputError, match="too long"):
        checked_route({"track_points": [{"x": x, "y": 0} for x in (-170, 170, -170)]})
    good = {"x": 1.0, "y": 1.0}
    assert checked_route({"track_points": [good, None, {"x": None, "y": 1}, {"x": float("nan"), "y": 1}, good]})["track_points"] == [good, good]
    with pytest.raises(InputError, match="no track"):
        checked_route({})


@pytest.mark.parametrize("year", [1, 9999])
def test_absurd_dates_only_lose_the_date(year):
    fixes = [Fix(f.lat, f.lon, f.time.replace(year=year)) for f in ride(L_ROUTE)[0]]
    pts = "".join(f'<trkpt lat="{f.lat}" lon="{f.lon}"><time>{year:04d}-01-01T{i // 3600:02d}:{i // 60 % 60:02d}:{i % 60:02d}Z</time></trkpt>' for i, f in enumerate(fixes))
    r = crunch(route_json(L_ROUTE), "1", [("a.gpx", f"<gpx><trk><trkseg>{pts}</trkseg></trk></gpx>".encode())], None, None, 250_000)
    assert r["differences"] == [] and (r["ride"]["date"] is None or year == 9999)
