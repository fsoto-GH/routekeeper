import pytest

from routekeeper.geo.clean import clean_ride
from routekeeper.geo.cues import for_rwgps, remap_cues
from routekeeper.geo.deviations import analyse
from routekeeper.geo.match import match_ride
from routekeeper.geo.splice import Replacement, splice_track, track_along

from synth import L_ROUTE, ride, route_json

DETOUR_RIDE = [(0, 0), (4000, 0), (4000, 500), (5000, 500), (5000, 0), (6000, 0), (6000, 4000)]


def _cue_at(track, along, dist, **extra):
    i = int(min(range(len(along)), key=lambda k: abs(along[k] - dist)))
    p = track[i]
    return {"i": i, "x": p["x"], "y": p["y"], "d": float(along[i]), **extra}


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
    other = Replacement(rep.route_from_m + 100, rep.route_to_m + 100, rep.path_latlon)
    with pytest.raises(ValueError):
        splice_track(track, [rep, other])
