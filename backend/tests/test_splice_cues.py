import numpy as np
import pytest

from routekeeper.geo.clean import clean_ride
from routekeeper.geo.core import haversine_m
from routekeeper.geo.cues import draft_cues, for_rwgps, remap_cues
from routekeeper.geo.deviations import analyse
from routekeeper.geo.match import match_ride
from routekeeper.geo.splice import Replacement, splice_track, track_along

from synth import L_ROUTE, PROJ, ride, route_json, route_latlon

DETOUR_RIDE = [(0, 0), (4000, 0), (4000, 500), (5000, 500), (5000, 0), (6000, 0), (6000, 4000)]


def _cue_at(track, along, dist, **extra):
    i = int(min(range(len(along)), key=lambda k: abs(along[k] - dist)))
    p = track[i]
    return {"i": i, "x": p["x"], "y": p["y"], "d": float(along[i]), **extra}


def track_place(track, m):
    along = track_along(track)
    return [float(np.interp(m, along, [p[k] for p in track])) for k in ("y", "x")]


@pytest.fixture
def setup():
    rj = route_json(L_ROUTE)
    track = rj["track_points"]
    along = track_along(track)
    cues = [
        _cue_at(track, along, 1000, t="Straight", n="Continue onto Main St"),
        _cue_at(track, along, 4500, t="Generic", n="Bridge closed ahead", _e=1),
        _cue_at(track, along, 6000, t="Left", n="Turn left onto North Rd", _e=1),
        _cue_at(track, along, 9000, t="Generic", n="Controle: gas station"),
    ]
    lats = [p["y"] for p in track]
    lons = [p["x"] for p in track]
    a = analyse(match_ride(lats, lons, clean_ride([ride(DETOUR_RIDE)])))
    det = [d for d in a.deviations if d.kind == "detour"][0]
    rep = Replacement(det.route_from_m, det.route_to_m, det.rider_latlon)
    return track, cues, rep


def test_splice_length_and_mapping(setup):
    track, _, rep = setup
    sp = splice_track(track, [rep])
    assert sp.length_m == pytest.approx(11000, abs=200)
    assert sp.removed_m == pytest.approx(1000, abs=100)
    assert len(sp.changed) == 1
    # Kept vertices keep their coordinates.
    for old, new in enumerate(sp.old_to_new):
        if new is not None:
            assert sp.track[new]["x"] == track[old]["x"]
            assert sp.track[new]["y"] == track[old]["y"]
    # Removed vertices are exactly those inside the detour.
    along = track_along(track)
    removed = [k for k, n in enumerate(sp.old_to_new) if n is None]
    assert all(rep.route_from_m - 25 <= along[k] <= rep.route_to_m + 25 for k in removed)


def test_cues_kept_moved_and_dropped(setup):
    track, cues, rep = setup
    sp = splice_track(track, [rep])
    res = remap_cues(cues, track, sp)
    kept = [c for c in res.cues if not c.get("draft")]
    assert [c["n"] for c in kept] == ["Continue onto Main St", "Turn left onto North Rd", "Controle: gas station"]
    assert [c["n"] for c in res.dropped] == ["Bridge closed ahead"]
    for c in kept:
        orig = next(o for o in cues if o["n"] == c["n"])
        assert (c["x"], c["y"]) == (orig["x"], orig["y"])
        assert c.get("_e") == orig.get("_e")
    # Cues after the detour move ~1 km further along.
    north = next(c for c in kept if c["n"].startswith("Turn left"))
    assert north["d"] == pytest.approx(7000, abs=200)


def test_draft_turns_for_detour(setup):
    track, cues, rep = setup
    sp = splice_track(track, [rep])
    res = remap_cues(cues, track, sp)
    sides = [("L" if "Left" in d["t"] else "R") for d in res.drafts]
    assert sides == ["L", "R", "R", "L"], res.drafts
    assert all(d["draft"] for d in res.drafts)
    payload = for_rwgps(res.cues)
    assert all("draft" not in c for c in payload)


def test_overlapping_replacements_rejected(setup):
    track, _, rep = setup
    other = Replacement(rep.route_from_m + 200, rep.route_to_m + 100, rep.path_latlon)
    with pytest.raises(ValueError):
        splice_track(track, [rep, other])


def test_a_burst_of_turns_becomes_one_cue():
    from routekeeper.geo.cues import _bursts
    lone, pair = (0.0, 90.0), [(500.0, 90.0), (540.0, -90.0)]
    burst = [(1000.0, 90.0), (1050.0, -130.0), (1100.0, 130.0)]
    assert _bursts([lone, *pair, *burst]) == [[lone], [pair[0]], [pair[1]], burst]


def test_a_new_turn_is_marked_at_the_corner_when_points_are_far_apart():
    # The section starts between two points that are 170 m apart.
    old = route_json([(0, 0), (3400, 0)])["track_points"][::9]
    lat, lon = route_latlon([(1500, 0), (1500, 600), (2500, 600), (2500, 0)], spacing=25.0)
    sp = splice_track(old, [Replacement(1500, 2500, np.c_[lat, lon].tolist())])
    corners = [(1500, 0), (1500, 600), (2500, 600), (2500, 0)]
    xy = PROJ.to_xy([c["y"] for c in draft_cues(sp)], [c["x"] for c in draft_cues(sp)])
    assert len(xy) == 4 and all(np.hypot(*(p - c)) < 20 for p, c in zip(xy, corners))


def test_new_turns_get_the_names_of_the_roads(setup):
    track, cues, rep = setup
    sp = splice_track(track, [rep])
    lo, hi = sp.changed[0]
    start = sp.track[sp.begins[0]]["d"]
    turns = [d["d"] - start for d in draft_cues(sp)]
    # The first turn has no name, the third stays on its road, and the last goes back onto the route.
    names = [(turns[1], turns[3], "Orth Road"), (turns[3], turns[3] + 200, "Main St")]
    texts = [d["n"] for d in draft_cues(sp, names=[names])]
    assert texts == ["Left (check road name)", "Turn right onto Orth Road", "Turn right to stay on Orth Road",
                     "Turn left onto Main St"]
    assert [d["t"] for d in draft_cues(sp, names=[names])] == ["Left", "Right", "Right", "Left"]


def test_a_name_has_to_cover_half_of_the_stretch():
    from routekeeper.geo.cues import _burst_text, road_at
    names = [(0, 30, "A"), (30, 100, "B"), (200, 210, "C")]
    assert road_at(names, 0, 100) == "B"
    assert road_at(names, 180, 260) is None
    assert road_at([], 0, 100) is None
    # A road that comes in two pieces still counts as one.
    assert road_at([(0, 30, "A"), (30, 50, "B"), (50, 80, "A")], 0, 100) == "A"
    assert _burst_text([0, 10, 20], names) == "3 turns close together to B"
    assert _burst_text([300, 310, 320], names) == "3 turns close together (check road names)"


ORTH = "Orth Road"


def _kept_near_the_first_turn(setup, before_m, text, kind="Left", named=True):
    """The drafts at the first corner (4000 m, left) when the route has a cue some way before it."""
    track, _, rep = setup
    along = track_along(track)
    cue = _cue_at(track, along, 4000 - before_m, t=kind, n=text)
    sp = splice_track(track, [rep])
    res = remap_cues([cue], track, sp, names=[[(0, 450, ORTH)]] if named else [])
    assert [c["n"] for c in res.cues if not c.get("draft")] == [text]
    return [d for d in res.drafts if abs(d["d"] - 4000) < 60]


def test_a_new_turn_gets_its_cue_beside_one_for_another_turn(setup):
    # Another road, the other way, or no way to tell: an extra cue is easy to remove, a missing one is not.
    assert len(_kept_near_the_first_turn(setup, 50, "Turn left onto Main St")) == 1
    assert len(_kept_near_the_first_turn(setup, 20, "Turn right onto Main St", "Right")) == 1
    assert len(_kept_near_the_first_turn(setup, 20, "Turn left onto Main St")) == 1
    assert len(_kept_near_the_first_turn(setup, 50, "Left", named=False)) == 1


def test_a_cue_for_the_same_turn_is_not_doubled(setup):
    assert _kept_near_the_first_turn(setup, 20, "Left", named=False) == []
    assert _kept_near_the_first_turn(setup, 50, f"Turn left onto {ORTH}") == []


def test_a_line_that_turns_back_says_so():
    # A leg out and back: right onto it, around, and right again.
    track = route_json([(0, 0), (6000, 0)])["track_points"]
    lat, lon = route_latlon([(3000, 0), (3000, -800), (3000, 0)], spacing=25.0)
    turns = draft_cues(splice_track(track, [Replacement(3000, 3000, np.c_[lat, lon].tolist())]))
    assert [d["n"] for d in turns if d["t"] == "Generic"] == ["Turn around"], turns
    back = next(d for d in turns if d["n"] == "Turn around")
    assert back["d"] == pytest.approx(3800, abs=30)
    assert len(turns) == 3


def test_two_changes_that_meet_at_a_corner_give_it_one_cue():
    track = route_json([(0, 0), (6000, 0)])["track_points"]
    path = lambda *places: np.c_[route_latlon(places, spacing=25.0)].tolist()
    one = Replacement(1000, 2000, path((1000, 0), (1000, 500), (2000, 500), (2000, 0)))
    two = Replacement(2000, 3000, path((2000, 0), (2600, 0), (2600, -500), (3000, -500), (3000, 0)))
    meet = 2000.0  # the first comes down onto the route here, and the second goes on along it
    drafts = draft_cues(splice_track(track, [one, two]), names=[[], [(-20, 600, "Main St")]])
    assert drafts[0]["d"] == pytest.approx(1000, abs=5)  # at the corner, and not at the first new point
    here = [d for d in drafts if haversine_m(d["y"], d["x"], *track_place(track, meet)) < 40]
    assert [d["n"] for d in here] == ["Turn left onto Main St"], drafts


def test_names_keep_their_place_on_a_change_that_goes_far():
    # 85 km east, then far north: on a plane around the route the metres are not quite real ones.
    track = [{"x": -88.0, "y": 40.0}, {"x": -88.0, "y": 40.001}, {"x": -87.0, "y": 41.5}, {"x": -87.0, "y": 41.501}]
    line = [[40.001, -88.0 + k / 1000] for k in range(1001)] + [[40.001 + 1.499 * k / 1500, -87.0] for k in range(1, 1501)]
    along = track_along(track)
    sp = splice_track(track, [Replacement(float(along[1]), float(along[2]), line)])
    east = sum(float(haversine_m(40.001, -88.0 + k / 1000, 40.001, -87.999 + k / 1000)) for k in range(1000))
    turns = draft_cues(sp, names=[[(0, east - 5, "Main St"), (east - 5, east + 95, "Oak St")]])
    turn = next(d for d in turns if haversine_m(d["y"], d["x"], 40.001, -87.0) < 100)
    assert turn["n"] == "Turn left onto Oak St"
