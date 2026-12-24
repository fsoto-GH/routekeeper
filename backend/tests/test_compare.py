from datetime import timedelta

import httpx
import pytest

from routekeeper.compare import compare, id_from, report
from routekeeper.geo.core import Fix
from routekeeper.rwgps import RwgpsClient, RwgpsError, trip_fixes

from synth import L_ROUTE, ride, route_json

DETOUR = [(0, 0), (4000, 0), (4000, 500), (5000, 500), (5000, 0), (6000, 0), (6000, 4000)]


def _later(fixes, minutes):
    return [Fix(f.lat, f.lon, f.time + timedelta(minutes=minutes)) for f in fixes]


def _halves(cut_m=5000, skip_m=0):
    fixes = ride(DETOUR)[0]
    return fixes[: int(cut_m / 6)], fixes[int((cut_m + skip_m) / 6):]


def _only_detour(result):
    assert [d.kind for d in result.deviations] == ["detour"], result.deviations
    d = result.deviations[0]
    assert d.route_from_m == pytest.approx(4000, abs=75)
    assert d.route_to_m == pytest.approx(5000, abs=75)
    return d


def test_photo_stop_mid_detour_keeps_the_detour():
    a, b = _halves()
    d = _only_detour(compare(route_json(L_ROUTE), [[a + _later(b, 10)]]))
    assert not d.incomplete


def test_fit_auto_pause_mid_detour_keeps_the_detour():
    a, b = _halves()
    assert not _only_detour(compare(route_json(L_ROUTE), [[a, b]])).incomplete


def test_missing_data_mid_detour_is_flagged():
    a, b = _halves(4700, skip_m=600)
    assert _only_detour(compare(route_json(L_ROUTE), [[a, _later(b, 10)]])).incomplete


def test_rwgps_trip_gives_the_same_answer_as_a_file():
    fixes = ride(DETOUR)[0]
    trip = {"track_points": [{"x": f.lon, "y": f.lat, "t": int(f.time.timestamp())} for f in fixes]
            + [{"t": 1}]}  # RwGPS trips can hold points without a position
    result = compare(route_json(L_ROUTE), [trip_fixes(trip)])
    _only_detour(result)
    assert "km 4.0-5.0" in report(result)


def test_ids_and_links():
    assert id_from("123", "route") == "123"
    assert id_from("https://ridewithgps.com/routes/123?privacy_code=x", "route") == "123"
    with pytest.raises(ValueError):
        id_from("https://ridewithgps.com/trips/123", "route")


def test_private_route_gives_a_clear_error():
    c = RwgpsClient("k", "t", transport=httpx.MockTransport(lambda r: httpx.Response(404)))
    with pytest.raises(RwgpsError, match="no such route"):
        c.route("1")
