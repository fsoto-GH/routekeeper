"""A controle reached by another road, and legs ridden on purpose."""
import numpy as np
import pytest

from routekeeper.compare import compare
from routekeeper.geo.deviations import controle_points
from routekeeper.geo.splice import Replacement, splice_track

from synth import PROJ, ride, route_json

CTRL = (5500, 3000)
# Out and back to the controle on road A (x = 5000).
ROAD_A = [(0, 0), (5000, 0), (5000, 3000), CTRL, (5000, 3000), (5000, 0), (12000, 0)]


def compared(route_wp, ride_wp, ctrl=None, reverse=False):
    pois = []
    if ctrl:
        lat, lon = PROJ.to_latlon(np.array([ctrl], dtype=float))[0]
        pois = [{"name": "Control 1", "lat": float(lat), "lng": float(lon)}]
    route = route_json(route_wp, pois=pois)
    return route, compare(route, [ride(ride_wp[::-1] if reverse else ride_wp)])


def spliced(route, result, kinds):
    return splice_track(route["track_points"], [
        Replacement(d.route_from_m, d.route_to_m, d.rider_latlon) for d in result.deviations if d.kind in kinds])


@pytest.mark.parametrize("reverse", [False, True])
@pytest.mark.parametrize("ride_wp, new_length, road_a_ridden", [
    # Road A closed; road B leaves from the same junction.
    ([(0, 0), (5000, 0), (4000, 1500), (4000, 3500), CTRL, (4000, 3500), (4000, 1500), (5000, 0), (12000, 0)],
     12000 + 2 * (np.hypot(1000, 1500) + 2000 + np.hypot(1500, 500)), False),
    # Road B leaves from the next junction.
    ([(0, 0), (6000, 0), (6000, 3000), CTRL, (6000, 3000), (6000, 0), (12000, 0)], 12000 + 7000, False),
    # Out on road A, back on road B.
    ([(0, 0), (5000, 0), (5000, 3000), CTRL, (6000, 3000), (6000, 0), (12000, 0)], 12000 + 6000, True),
])
def test_another_road_to_the_controle_is_a_route_change(ride_wp, new_length, road_a_ridden, reverse):
    route, a = compared(ROAD_A, ride_wp, CTRL, reverse)
    assert "controle" not in {d.kind for d in a.deviations}
    assert "detour" in {d.kind for d in a.deviations}
    # Road A is 7 km there and back, and must not count as ridden.
    assert a.coverage_pct < (80 if road_a_ridden else 68)
    # Using every change gives the route as ridden.
    assert spliced(route, a, ("detour", "spur")).length_m == pytest.approx(new_length, rel=0.03)


@pytest.mark.parametrize("reverse", [False, True])
def test_added_scenic_leg_can_be_used(reverse):
    route, a = compared([(0, 0), (12000, 0)], [(0, 0), (6000, 0), (6000, 4000), (6000, 0), (12000, 0)], reverse=reverse)
    assert [d.kind for d in a.deviations] == ["spur"]
    assert a.coverage_pct > 98
    new = spliced(route, a, ("spur",))
    assert new.length_m == pytest.approx(20000, rel=0.02)
    assert sum(i is None for i in new.old_to_new) <= 1  # the rest of the route is untouched


@pytest.mark.parametrize("reverse", [False, True])
def test_skipped_leg_is_a_change(reverse):
    route, a = compared([(0, 0), (6000, 0), (6000, 4000), (6000, 0), (12000, 0)], [(0, 0), (12000, 0)], reverse=reverse)
    assert [d.kind for d in a.deviations] == ["detour"]
    assert a.coverage_pct < 65
    assert spliced(route, a, ("detour",)).length_m == pytest.approx(12000, rel=0.02)


def test_shop_at_the_controle_is_still_a_stop():
    _, a = compared([(0, 0), (12000, 0)], [(0, 0), (6000, 0), (6000, 150), (6000, 0), (12000, 0)], (6000, 0))
    assert [d.kind for d in a.deviations] == ["controle"]
    assert a.coverage_pct > 98


def test_stops_without_a_place_and_the_other_name_of_their_kind():
    route = route_json([(0, 0), (1000, 0)], pois=[
        {"name": "Shell", "poi_type_name": "Control", "lat": 41.95, "lng": -87.7}, {"name": "Control 9", "lat": 41.95, "lng": None}])
    route["course_points"] = [{"t": "Control", "n": "Control 3", "y": 41.95, "x": None}]
    found = controle_points(route)
    assert len(found) == 3 and found[0].tolist() == [41.95, -87.7]  # that one, the start and the finish
