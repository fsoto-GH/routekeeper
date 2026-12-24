import numpy as np
import pytest

from routekeeper.geo.clean import clean_ride
from routekeeper.geo.deviations import analyse, controle_points
from routekeeper.geo.match import match_ride

from synth import L_ROUTE, ride, route_json, route_latlon


def run(route_wp, ride_files, controles=None):
    lats, lons = route_latlon(route_wp)
    cleaned = clean_ride(ride_files)
    m = match_ride(lats, lons, cleaned)
    return analyse(m, controles), cleaned


def kinds(a, kind):
    return [d for d in a.deviations if d.kind == kind]


def test_clean_ride_matches():
    a, _ = run(L_ROUTE, [ride(L_ROUTE)])
    assert a.direction == "forward"
    assert not a.loop
    assert a.deviations == []
    assert a.coverage_pct > 97


def test_known_detour():
    rider = [(0, 0), (4000, 0), (4000, 500), (5000, 500), (5000, 0), (6000, 0), (6000, 4000)]
    a, _ = run(L_ROUTE, [ride(rider)])
    detours = kinds(a, "detour")
    assert len(detours) == 1, a.deviations
    d = detours[0]
    assert d.route_from_m == pytest.approx(4000, abs=75)
    assert d.route_to_m == pytest.approx(5000, abs=75)
    assert d.rider_len_m == pytest.approx(2000, abs=150)
    assert d.max_sep_m == pytest.approx(500, abs=30)
    assert kinds(a, "gap") == []


def test_stops_and_spur_are_not_detours():
    rider = [(0, 0), (3000, 0), (3000, 250), (3000, 0), (6000, 0), (6000, 4000)]
    files = [ride(rider, stops=[(2000, 600), (7500, 900)])]
    a, cleaned = run(L_ROUTE, files)
    assert cleaned.stats["stops"] >= 2
    assert kinds(a, "detour") == []
    assert kinds(a, "gap") == []
    spurs = kinds(a, "spur")
    assert len(spurs) == 1
    assert spurs[0].route_from_m == pytest.approx(3000, abs=75)


def test_spur_at_controle_is_classified_controle():
    rider = [(0, 0), (3000, 0), (3000, 250), (3000, 0), (6000, 0), (6000, 4000)]
    rj = route_json(L_ROUTE, pois=[{"type_name": "Control", "name": "Gas station",
                                    "lat": route_latlon([(3000, 150), (3000, 151)])[0][0],
                                    "lng": route_latlon([(3000, 150), (3000, 151)])[1][0]}])
    a, _ = run(L_ROUTE, [ride(rider)], controles=controle_points(rj))
    assert [d.kind for d in a.deviations] == ["controle"]


LOOP = [(0, 0), (4000, 0), (4000, 2500), (0, 2500), (0, 0)]  # 13 km


def test_loop_started_mid_route():
    # Start at (4000, 1250): 5250 m along the loop, ride all the way round.
    rider = [(4000, 1250), (4000, 2500), (0, 2500), (0, 0), (4000, 0), (4000, 1250)]
    a, _ = run(LOOP, [ride(rider)])
    assert a.loop
    assert a.direction == "forward"
    assert a.start_offset_m == pytest.approx(5250, abs=60)
    assert a.deviations == []
    assert a.coverage_pct > 95


def test_reversed_ride():
    a, _ = run(L_ROUTE, [ride(L_ROUTE[::-1])])
    assert a.direction == "reverse"
    assert a.deviations == []
    assert a.coverage_pct > 97


def test_reversed_ride_with_detour_reports_original_distances():
    rider = [(6000, 4000), (6000, 0), (5000, 0), (5000, 500), (4000, 500), (4000, 0), (0, 0)]
    a, _ = run(L_ROUTE, [ride(rider)])
    assert a.direction == "reverse"
    detours = kinds(a, "detour")
    assert len(detours) == 1
    assert detours[0].route_from_m == pytest.approx(4000, abs=75)
    assert detours[0].route_to_m == pytest.approx(5000, abs=75)
    # Rider geometry is given in the route's direction: starts near x=4000.
    assert detours[0].rider_latlon[0][1] < detours[0].rider_latlon[-1][1]


# Out-and-back on one road with a lollipop at the turnaround (12 km).
OUT_BACK = [(0, 0), (5000, 0), (5500, 0), (5500, 500), (5000, 500), (5000, 0), (0, 0)]


def test_out_and_back_matches_each_pass():
    a, _ = run(OUT_BACK, [ride(OUT_BACK)])
    assert a.direction == "forward"
    assert a.deviations == []
    assert a.coverage_pct > 95


def test_out_and_back_detour_on_return_leg():
    rider = [(0, 0), (5000, 0), (5500, 0), (5500, 500), (5000, 500), (5000, 0),
             (3000, 0), (3000, 400), (2000, 400), (2000, 0), (0, 0)]
    a, _ = run(OUT_BACK, [ride(rider)])
    detours = kinds(a, "detour")
    assert len(detours) == 1, a.deviations
    # Return leg: 7000 m to the lollipop exit, then 2000 m back to x=3000.
    assert detours[0].route_from_m == pytest.approx(9000, abs=75)
    assert detours[0].route_to_m == pytest.approx(10000, abs=75)


def test_device_off_is_a_gap_not_a_detour():
    a, cleaned = run(L_ROUTE, [ride(L_ROUTE, gaps=[(3000, 5000)])])
    assert cleaned.stats["splits"] >= 1
    assert kinds(a, "detour") == []
    gaps = kinds(a, "gap")
    assert len(gaps) == 1
    assert gaps[0].route_from_m == pytest.approx(3000, abs=75)
    assert gaps[0].route_to_m == pytest.approx(5000, abs=75)


def test_two_files_for_one_ride():
    first = ride(L_ROUTE, gaps=[(5000, 1e9)])
    second = ride(L_ROUTE, start_along=5000, seed=2)
    # Shift the second file's times so it follows the first.
    from datetime import timedelta
    second = [[type(f)(f.lat, f.lon, f.time + timedelta(hours=2)) for f in second[0]]]
    a, _ = run(L_ROUTE, [second, first])  # out of order on purpose
    assert kinds(a, "detour") == []
    assert a.coverage_pct > 95


@pytest.mark.parametrize("start", [0, 5250, 12990])
@pytest.mark.parametrize("reverse", [False, True])
def test_device_off_on_a_loop_is_reported(start, reverse):
    # GPS wobble backwards on a loop must not count as a full lap.
    import numpy as np
    from routekeeper.geo.core import cumulative, point_at
    wp = np.array(LOOP, dtype=float)
    along = cumulative(wp)
    first = [tuple(point_at(wp, along, start))]
    rider = first + [p for p, a in zip(LOOP, along) if a > start] + [p for p, a in zip(LOOP, along) if 0 < a < start] + first
    if reverse:
        rider = rider[::-1]
    a, _ = run(LOOP, [ride(rider, gaps=[(3000, 5000)], noise=6)])
    assert a.direction == ("reverse" if reverse else "forward")
    assert [d.kind for d in a.deviations] == ["gap"], a.deviations
    gap = a.deviations[0]
    assert gap.route_len_m == pytest.approx(2000, abs=100)
    expected = (start - 5000 if reverse else start + 3000) % 13000
    assert gap.route_from_m == pytest.approx(expected, abs=75)
    assert a.coverage_pct == pytest.approx(100 * 11 / 13, abs=1.5)


BIG = [(0, 0), (30_000, 0), (30_000, 30_000), (0, 30_000), (0, 300)]


@pytest.mark.parametrize("way, rode, expected", [
    (BIG, BIG, True),
    (BIG, BIG[::-1], False),
    ([(0, 0), (60_000, 0), (0, 0)], [(0, 0), (60_000, 0), (0, 0)], None),  # out and back: every piece fits both ways
    (BIG[:3], BIG[:2], None),                                              # too short to be worth it
])
def test_direction_from_samples(way, rode, expected):
    from routekeeper.geo import match as m
    fwd = m.prepare_route(*route_latlon(way))
    rev = m.prepare_route(*route_latlon(way), proj=fwd.proj, reverse=True)
    assert m._direction(fwd, rev, clean_ride([ride(rode, speed=9)]), m.MatchOptions()) is expected


def test_direction_is_left_open_when_the_samples_disagree():
    from routekeeper.geo import match as m
    # A figure of eight with the second loop ridden the other way round.
    eight = [(0, 0), (15_000, 0), (15_000, 15_000), (0, 15_000), (0, 0), (-15_000, 0), (-15_000, -15_000), (0, -15_000), (0, 0)]
    fwd = m.prepare_route(*route_latlon(eight))
    rev = m.prepare_route(*route_latlon(eight), proj=fwd.proj, reverse=True)
    rode = eight[:5] + eight[5:-1][::-1] + eight[-1:]
    assert m._direction(fwd, rev, clean_ride([ride(rode, speed=9)]), m.MatchOptions()) is None
