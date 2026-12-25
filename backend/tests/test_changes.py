"""What changed in a copy, worked out from the two routes."""
import copy as copying

import numpy as np
import pytest

from routekeeper.geo.core import InputError
from routekeeper.geo.splice import track_along
from routekeeper.web.changes import changes, original_of

from synth import route_json
from test_copy import Account, at, no_waiting, original, request_for, visitor  # noqa: F401
from test_web import WAY


@pytest.fixture
def copied():
    """A signed-in visitor who has just made a copy, and their RideWithGPS account."""
    account = Account()
    c = visitor(account)
    assert c.post("/api/copy", json=request_for(c)).status_code == 200
    return c, account


def look(c, query=""):
    r = c.get(f"/api/changes/777{query}")
    assert r.status_code == 200, r.text
    return r.json()


def texts(cues):
    return [c["text"] for c in cues]


def between(way, other, **more):
    return changes({**route_json(way)}, "1", {**route_json(other), **more}, "2")


def spans(found):
    return [tuple(round(s[k], -2) for k in ("original_from_m", "original_to_m", "from_m", "to_m")) for s in found["sections"]]


def test_a_new_copy_shows_what_was_changed(copied):
    c, account = copied
    found = look(c)
    assert (found["copy"]["id"], found["original"]["id"]) == ("777", "11111") and found["visibility"] == "public" and not found["no_cues"]
    assert spans(found) == [(4000, 5000, 4000, 6000)]
    s, = found["sections"]
    assert (s["n"], s["near"]["name"]) == (1, "Control 2") and len(s["line"]) > 10 and len(s["original_line"]) > 10
    assert [x["type"] for x in found["new_cues"]] == ["Left", "Right", "Right", "Left"]
    assert texts(found["check_cues"]) == ["Keep going on Main St"] and found["edited_cues"] == []
    assert [(x["text"], round(x["at_m"], -2)) for x in found["removed_cues"]] == [("Control 2: bridge cafe", 4500)]
    assert texts(found["lost_controls"]) == ["Control 2"]
    assert all(abs(x["lat"] - 41.9) < 0.1 and abs(x["lon"] + 87.7) < 0.1
               for k in ("new_cues", "check_cues", "removed_cues", "lost_controls") for x in found[k])
    assert not any(m != "GET" for m, _ in account.log[-2:])


def test_later_edits_on_ridewithgps_show_up(copied):
    c, account = copied
    cues = account.new["course_points"]
    next(x for x in cues if x["t"] == "Left" and "check road name" in x["n"])["n"] = "Left onto Oak St"
    next(x for x in cues if x["n"] == "Keep going on Main St")["n"] = "Right onto Main St"
    cues.remove(next(x for x in cues if x["n"] == "North Rd"))
    account.new["visibility"] = "private"
    found = look(c)
    assert "Left onto Oak St" in texts(found["new_cues"]) and found["visibility"] == "private"
    account.new["visibility"] = "followers_only"
    assert look(c)["visibility"] is None
    assert [(x["was"], x["text"]) for x in found["edited_cues"]] == [("Keep going on Main St", "Right onto Main St")]
    assert found["check_cues"] == [] and texts(found["removed_cues"]) == ["Control 2: bridge cafe", "North Rd"]


def test_new_icons_are_the_ones_the_original_does_not_have():
    account = Account()
    c = visitor(account)
    lat, lon = at(3000, 0)
    wanted = {**request_for(c), "crossings": [{"at_m": 3000, "lat": lat, "lon": lon, "text": "Railroad tracks", "cue": False, "icon": True}]}
    assert c.post("/api/copy", json=wanted).status_code == 200
    icon, = look(c)["new_icons"]
    assert (icon["text"], icon["type"]) == ("Railroad tracks", "caution") and icon["at_m"] == pytest.approx(3000, abs=15)


def test_a_copy_without_cues_says_only_that(copied):
    c, account = copied
    account.new["course_points"] = []
    found = look(c)
    assert found["no_cues"] and found["lost_controls"] == [] and found["new_cues"] == []


def test_the_original_can_be_given_when_the_copy_does_not_name_it(copied):
    c, account = copied
    account.new["description"] = "My own words"
    r = c.get("/api/changes/777")
    assert r.status_code == 422 and "Add the link of the original" in r.json()["detail"]
    assert len(look(c, "?original=https://ridewithgps.com/routes/11111")["sections"]) == 1
    assert c.get("/api/changes/777?original=777").status_code == 422
    assert c.get("/api/changes/777?original=nope").status_code == 400
    assert c.get("/api/changes/nope").status_code == 400


def test_a_private_copy_needs_a_sign_in():
    account = Account()
    maker = visitor(account)
    maker.post("/api/copy", json=request_for(maker))

    def upstream(r):
        import httpx
        return httpx.Response(403) if r.url.path == "/routes/777.json" else account(r)
    r = visitor(upstream, signed_in=False).get("/api/changes/777")
    assert r.status_code == 403 and "connect RideWithGPS first" in r.json()["detail"]


def test_the_original_is_named_in_the_description():
    assert original_of({"description": "Edited copy of https://ridewithgps.com/routes/123, made with routekeeper"}) == "123"
    assert original_of({"description": "See https://ridewithgps.com/routes/123"}) is None
    assert original_of({}) is None


@pytest.mark.parametrize("other, want", [
    (WAY, []),
    ([(0, 0), (3000, 0), (3000, 400), (3000, 0), *WAY[1:]], [(3000, 3000, 3000, 3800)]),            # a leg added at one point
    ([(0, 500), (1000, 500), (1000, 0), *WAY[1:]], [(0, 1000, 0, 1500)]),                          # another start
    ([(0, 0), (6000, 0), (6000, 3000), (6500, 3000)], [(9000, 10000, 9000, 9500)]),                # another finish
    ([(0, 0), (1000, 0), (1000, 300), (2000, 300), (2000, 0), (4000, 0), (4000, 300), (5000, 300), (5000, 0), *WAY[1:]],
     [(1000, 2000, 1000, 2600), (4000, 5000, 4600, 6200)]),
])
def test_finds_every_change(other, want):
    assert spans(between(WAY, other)) == want


def test_a_leg_left_out_is_found_though_the_road_is_still_used():
    found = between([(0, 0), (3000, 0), (3000, 400), (3000, 0), (6000, 0)], [(0, 0), (6000, 0)])
    assert spans(found) == [(3000, 3800, 3000, 3000)]


def test_the_ends_of_a_change_are_exact_when_points_are_far_apart():
    far = route_json([(0, 0), (6000, 0), (6000, 4000)])
    far["track_points"] = [far["track_points"][i] for i in (0, 300, -1)]
    other = route_json([(0, 0), (2500, 0), (2500, 300), (3500, 300), (3500, 0), (6000, 0), (6000, 4000)])
    s, = changes(far, "1", other, "2")["sections"]
    assert (s["original_from_m"], s["original_to_m"], s["to_m"]) == pytest.approx((2500, 3500, 4100), abs=15)


def test_rounding_and_dropped_points_are_not_changes():
    other = route_json(WAY)
    rng = np.random.default_rng(1)
    for p in other["track_points"]:
        p["x"], p["y"] = p["x"] + rng.normal(0, 1e-5), round(p["y"], 5)
    other["track_points"] = other["track_points"][::2] + other["track_points"][-1:]
    assert changes(route_json(WAY), "1", other, "2")["sections"] == []


def test_distances_are_the_ones_ridewithgps_shows():
    old, new = original(), original()
    for route in (old, new):
        for p, m in zip(route["track_points"], track_along(route["track_points"])):
            p["d"] = m * 1.01
    new["course_points"][3]["n"] = "South Rd"
    found = changes(old, "1", new, "2")
    assert found["copy"]["length_m"] == pytest.approx(10_100, abs=2)
    assert found["edited_cues"][0]["at_m"] == pytest.approx(6060, abs=12)
    broken = copying.deepcopy(new)
    broken["track_points"][5]["d"] = 0
    assert changes(old, "1", broken, "2")["copy"]["length_m"] == pytest.approx(10_000, abs=2)


def test_the_same_text_twice_stays_with_its_own_place():
    old = original()
    first = old["course_points"][0]
    old["course_points"].insert(1, {**first, "i": first["i"] + 2})
    new = copying.deepcopy(old)
    del new["course_points"][0]
    found = changes(old, "1", new, "2")
    assert len(found["removed_cues"]) == 1 and found["new_cues"] == found["edited_cues"] == []


def test_routes_that_do_not_belong_together_are_refused():
    with pytest.raises(InputError, match="too little in common"):
        between(WAY, [(0, 9000), (6000, 9000), (6000, 12000)])
