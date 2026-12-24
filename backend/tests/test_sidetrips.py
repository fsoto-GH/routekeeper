import numpy as np
import pytest

from routekeeper.geo.core import resample
from routekeeper.geo.sidetrips import side_trips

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
