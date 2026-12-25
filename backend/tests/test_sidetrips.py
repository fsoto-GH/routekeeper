import numpy as np
import pytest

from routekeeper.geo.core import resample
from routekeeper.geo.deviations import Deviation
from routekeeper.geo.sidetrips import side_trips
from routekeeper.web.present import _side_trips
from synth import PROJ

STORE = [(0, 90), (0, 0)]  # 90 m up and back


def line(*way, noise=0.0):
    xy = resample(np.array(way, dtype=float), 25.0)[0]
    return xy + np.random.default_rng(1).normal(0, noise, xy.shape) if noise else xy


@pytest.mark.parametrize("way, at", [
    ([(0, 0), *STORE, (1000, 0), (1000, 800)], 0),                       # at the start
    ([(-500, 0), (0, 0), *STORE, (1000, 0), (1000, 800)], 500),          # on the way
    ([(-1000, 0), (0, 0), *STORE], 1000),                                # at the end
])
def test_a_stop_is_found_and_can_be_cut(way, at):
    xy = line(*way, noise=2.0)
    trip, = side_trips(xy)
    assert trip.at_m == pytest.approx(at, abs=45) and trip.length_m == pytest.approx(180, abs=45)
    (i, j), = trip.cuts
    rest = np.vstack([xy[: i + 1], xy[j:]])
    assert np.hypot(*np.diff(rest, axis=0).T).max() < 60
    assert rest[:, 1].max() < 90 or way[-1] == (1000, 800)


def test_two_visits_at_one_place_are_one_side_trip():
    xy = line((-500, 0), (0, 0), *STORE, (40, 0), (40, 90), (40, 0), (900, 0))
    trip, = side_trips(xy)
    assert trip.length_m == pytest.approx(360, abs=60)


@pytest.mark.parametrize("way", [
    [(0, 0), (1000, 0), (1000, 1000), (3000, 1000)],                     # corners
    [(0, 0), (90, 0), (90, 60), (180, 60), (180, 0), (900, 0)],          # a jog
    [(0, 0), (3000, 0), (3000, 50), (0, 50), (0, 900)],                  # too long to be a stop
    [(0, 0), (0, 400), (0, 0)],                                          # nothing but a side trip
])
def test_other_shapes_are_left_alone(way):
    assert side_trips(line(*way)) == []


@pytest.mark.parametrize("far", [120, 217, 700, 800, 1300, 5000, 15000])
@pytest.mark.parametrize("before", [0, 400])
def test_the_whole_wrong_turn_goes(far, before):
    # Turns left, goes back on the other side of the road, and takes the right way.
    way = [(0, 0), (0, far), (6, far), (6, 0), (900, 0), (900, -900)]
    xy = line(*([(-before, 0)] if before else []), *way, noise=3.0)
    trip, = side_trips(xy)
    assert trip.turned_back
    assert trip.length_m == pytest.approx(2 * far, rel=0.05, abs=50)
    (i, j), = trip.cuts
    assert np.vstack([xy[: i + 1], xy[j:]])[:, 1].max() < 40  # and no stub of it is left


def test_a_stop_within_a_wrong_turn_goes_with_it():
    xy = line((0, 0), (0, 1500), (-90, 1500), (0, 1500), (0, 3000), (0, 0), (900, 0), (900, -900))
    trip, = side_trips(xy)
    assert trip.turned_back and trip.length_m == pytest.approx(6180, abs=100)


@pytest.mark.parametrize("way", [
    [(-500, 0), (0, 0), (100, 0), (100, 100), (0, 100), (0, 10), (-10, -900)],      # around a block
    [(-500, 0), (0, 0), (300, 0), (300, 25), (0, 25), (0, 900)],                    # a hairpin bend
    [(-500, 0), (0, 0), (25, 25), (50, 0), (25, -25), (0, -5), (0, -900)],          # a roundabout
])
def test_only_going_back_the_same_way_is_a_wrong_turn(way):
    assert not any(t.turned_back for t in side_trips(line(*way)))


def test_a_long_loop_is_kept_whole():
    way = [(-900, 0), (0, 0), (0, 2000), (2000, 2000), (2000, 0), (0, 0), (0, -900)]
    assert side_trips(line(*way)) == []


def test_a_change_that_ends_where_it_began_is_not_a_wrong_turn():
    # The route has a leg here, and the rider took another road for it.
    way = [(0, 0), (0, 40), (400, 40), (400, 46), (6, 46), (60, 0)]
    assert not any(t.turned_back for t in side_trips(line(*way)))
    way = [(0, 0), (0, 40), (4000, 40), (4000, 46), (6, 46), (60, 0)]
    assert side_trips(line(*way)) == []


@pytest.mark.parametrize("control, left_out", [
    (None, True),
    ((0, 420), False),    # at the far end: going there was the point
    ((0, 10), True),      # where they turned off, so it stays on the line anyway
    ((800, 0), True),
])
def test_a_trip_to_a_control_is_not_left_out(control, left_out):
    ll = PROJ.to_latlon(line((-300, 0), (0, 0), (0, 400), (5, 400), (5, 0), (900, 0), (900, -900)))
    at = PROJ.to_latlon(np.array([control], dtype=float))[0] if control else None
    d = Deviation(1, "detour", 0, 2000, 2000, 3000, 900, ll.tolist(), False, False)
    trip, = _side_trips(d, [] if at is None else [{"lat": at[0], "lon": at[1]}])
    assert trip["turned_back"] is left_out


@pytest.mark.parametrize("radius, laps", [(60, 2), (300, 4), (3000, 3)])
def test_laps_are_not_the_way_back(radius, laps):
    a = np.linspace(0, 2 * np.pi * laps, int(2 * np.pi * laps * radius / 10))
    xy = line((-900, 0), (0, 0), *np.c_[radius * np.sin(a), radius - radius * np.cos(a)], (900, 0), noise=3.0)
    assert not any(t.turned_back for t in side_trips(xy))
    assert all(t.length_m < 1600 for t in side_trips(xy))
