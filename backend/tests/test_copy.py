"""Making an edited copy, against a stand-in that behaves like RideWithGPS did in the spike."""
import json
import re
from concurrent.futures import ThreadPoolExecutor
from email import message_from_bytes
from xml.etree import ElementTree

import httpx
import numpy as np
import pytest
from starlette.testclient import TestClient

from routekeeper.compare import compare as run_compare
from routekeeper.geo.clean import parse_gpx
from routekeeper.geo.core import haversine_m, simplify
from routekeeper.geo.splice import Replacement, splice_track, track_along
from routekeeper.rwgps import RwgpsClient, RwgpsError
from routekeeper.web.app import create_app
from routekeeper.web.config import Settings
from routekeeper.web.copy import place_cues

from synth import PROJ, ride, route_json
from test_web import DETOUR, OAUTH, WAY, compare, gpx, sign_in


def at(x, y):
    lat, lon = PROJ.to_latlon([(float(x), float(y))])[0]
    return float(lat), float(lon)


def original():
    r = route_json(WAY)
    along = track_along(r["track_points"])

    def cue(m, t, n, **extra):
        i = int(abs(along - m).argmin())
        p = r["track_points"][i]
        return {"i": i, "x": p["x"], "y": p["y"], "d": float(along[i]), "t": t, "n": n, **extra}

    def poi(x, y, name, kind):
        lat, lon = at(x, y)
        return {"id": len(name), "type": kind, "name": name, "lat": lat, "lng": lon, "description": 'Tom & "Co"', "distances": [1.0]}

    r.update(name="Test <400K> & more", description="Original text", user_id=99, visibility="public",
             course_points=[cue(1000, "Straight", "Main St", _e=1), cue(3960, "Right", "Keep going on Main St"),
                            cue(4500, "Control", "Control 2: bridge cafe"), cue(6000, "Left", "North Rd", description="see note")],
             points_of_interest=[poi(500, 20, "Control 1", "control"), poi(4500, -30, "Bridge cafe", "food"),
                                 poi(4500, -20, "Control 2", "control"), poi(6020, 3000, "Tap", "water")])
    return r


class Account:
    """ridewithgps.com for one signed-in user, who does not own route 11111."""

    def __init__(self, thin=1, fail=(), pending=2, default="public"):
        self.default = default
        self.thin, self.fail, self.pending = thin, set(fail), pending
        self.original, self.new, self.log = original(), None, []

    def __call__(self, r: httpx.Request) -> httpx.Response:
        path, key = r.url.path, None
        self.log.append((r.method, path))
        if path == "/oauth/token.json":
            return httpx.Response(200, json={"access_token": "tok"})
        if path == "/api/v1/users/current.json":
            return httpx.Response(200, json={"user": {"id": 1, "name": "Alex Rider"}})
        if path == "/routes/11111.json":
            return httpx.Response(200, json=self.original)
        if r.headers.get("authorization") != "Bearer tok":
            return httpx.Response(401)
        if (r.method, path) == ("GET", "/api/v1/routes/11111.json"):
            return httpx.Response(200, json={"route": self.original})
        if (r.method, path) == ("POST", "/api/v1/routes"):
            if "create" in self.fail:
                return httpx.Response(403)
            self._store(r)
            return httpx.Response(202, json={"task": {"id": 5, "status": "pending", "items": [], "errors": []}})
        if path == "/api/v1/tasks/5.json":
            self.pending -= 1
            if self.pending > 0:
                return httpx.Response(200, json={"task": {"id": 5, "status": "pending"}})
            if "duplicate" in self.fail:
                return httpx.Response(200, json={"task": {"status": "completed", "items": [], "errors": [{"code": "duplicate"}]}})
            return httpx.Response(200, json={"task": {"status": "completed", "items": [{"item_type": "route", "item_id": 777}], "errors": []}})
        if path == "/api/v1/routes/777.json" and r.method == "PUT":
            key, value = next(iter(json.loads(r.content)["route"].items()))
            if key in self.fail:
                return httpx.Response(422)
            if key == "course_points":
                value = [{**c, "x": self.new["track_points"][c["i"]]["x"], "y": self.new["track_points"][c["i"]]["y"]} for c in value]
            self.new[key] = value
            return httpx.Response(200, json={"route": self.new})
        if path == "/api/v1/routes/777.json":
            return httpx.Response(200, json={"route": self.new})
        raise AssertionError(f"unexpected {r.method} {path}")

    def _store(self, r):
        form = message_from_bytes(b"Content-Type: " + r.headers["content-type"].encode() + b"\r\n\r\n" + r.content)
        parts = {re.search(r'name="(\w+)"', p["Content-Disposition"])[1]: p.get_payload(decode=True) for p in form.get_payload()}
        assert parts["attach_waypoints"] == b"true"
        self.gpx = parts["file"]
        track = [{"x": f.lon, "y": f.lat} for f in parse_gpx(self.gpx)[0]]
        track = track[:: self.thin] + ([track[-1]] if (len(track) - 1) % self.thin else [])
        along = track_along(track)
        pois = []
        ns = {"g": "http://www.topografix.com/GPX/1/1"}
        for w in ElementTree.fromstring(self.gpx).findall("g:wpt", ns):
            lat, lon = float(w.get("lat")), float(w.get("lon"))
            near = min(float(haversine_m(lat, lon, p["y"], p["x"])) for p in track)
            pois.append({"name": w.findtext("g:name", None, ns), "type": w.findtext("g:cmt", None, ns), "lat": lat, "lng": lon,
                         "description": w.findtext("g:desc", None, ns), "distances": [1.0] if near <= 100 else []})
        self.new = {"id": 777, "name": parts["name"].decode(), "description": parts["description"].decode(), "visibility": self.default,
                    "track_points": track, "course_points": [], "points_of_interest": pois, "distance": float(along[-1])}


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(RwgpsClient.create_route, "__defaults__", (90, lambda s: None))
    monkeypatch.setattr("routekeeper.web.copy.time.sleep", lambda s: None)


def visitor(account, signed_in=True):
    c = TestClient(create_app(Settings(**OAUTH), httpx.MockTransport(account)), follow_redirects=False, base_url="http://localhost:8000")
    if signed_in:
        sign_in(c)
    return c


def request_for(c, **changes):
    found = compare(c, [("r.gpx", gpx(DETOUR))]).json()
    return {"route": "11111", "length_m": found["route"]["length_m"], "name": "My copy", "attempt": "a" * 32,
            "changes": [{k: d[k] for k in ("from_m", "to_m", "ride_line")} for d in found["differences"]], **changes}


@pytest.mark.parametrize("thin, asked, seen", [(1, {}, "public"), (3, {"private": True}, "private")])
def test_a_copy_is_made(thin, asked, seen):
    account = Account(thin=thin)
    before = json.dumps(account.original)
    c = visitor(account)
    r = c.post("/api/copy", json=request_for(c, **asked))
    assert r.status_code == 200, r.text
    copy, new = r.json(), account.new

    assert copy["url"] == "https://ridewithgps.com/routes/777" and copy["name"] == "My copy"
    assert copy["visibility"] == new["visibility"] == seen and copy["visibility_ok"] and copy["cues_ok"]
    assert copy["length_m"] == pytest.approx(11_000, abs=120)
    # Who can see it comes straight after the upload is finished, before anything else.
    after = account.log[max(i for i, x in enumerate(account.log) if x[1] == "/api/v1/tasks/5.json") + 1:]
    assert after[0] == ("PUT", "/api/v1/routes/777.json") and after[1] == ("GET", "/api/v1/routes/777.json")

    kept = {x["n"]: x for x in new["course_points"] if "check road name" not in x["n"]}
    assert set(kept) == {"Main St", "Keep going on Main St", "North Rd"}
    assert kept["Main St"]["_e"] == 1 and kept["North Rd"]["description"] == "see note"
    lat, lon = at(6000, 0)
    assert haversine_m(kept["North Rd"]["y"], kept["North Rd"]["x"], lat, lon) < 45
    assert [x["t"] for x in new["course_points"] if "check road name" in x["n"]] == ["Left", "Right", "Right", "Left"]
    assert [(p["name"], p["type"], p["description"]) for p in new["points_of_interest"]][1] == ("Bridge cafe", "food", 'Tom & "Co"')
    assert "routes/11111" in new["description"] and new["description"].endswith("Original text")

    assert json.dumps(account.original) == before
    assert not any(m != "GET" and "11111" in p for m, p in account.log)


def test_road_names_reach_the_cue_sheet():
    account = Account()
    c = visitor(account)
    wanted = request_for(c)
    for change in wanted["changes"]:
        change.update(on_roads=True, names=[{"from_m": -200, "to_m": 9000, "name": " Orth\n Road\x00"},
                                            {"from_m": 0, "to_m": 9000, "name": " \t "}])
    assert c.post("/api/copy", json=wanted).status_code == 200
    ours = [x["n"] for x in account.new["course_points"] if "Orth" in x["n"]]
    assert ours and all(re.fullmatch(r"Turn (left|right) (onto|to stay on) Orth Road", n) for n in ours), ours
    assert not any("check road name" in x["n"] for x in account.new["course_points"])

    wanted["changes"][0]["names"] = [{"from_m": 0, "to_m": 1, "name": "x" * 129}]
    assert c.post("/api/copy", json=wanted).status_code == 400


def test_railroad_crossings_get_a_cue_an_icon_or_both():
    account = Account()
    c = visitor(account)
    crossing = lambda m, x, y, text, **more: {"at_m": m, "lat": at(x, y)[0], "lon": at(x, y)[1], "text": text, "cue": True, "icon": True, **more}
    wanted = request_for(c)
    wanted["crossings"] = [crossing(2010, 2000, 0, " Railroad\n tracks "), crossing(2600, 2500, 0, "Icon only", cue=False),
                           crossing(3000, 3000, 0, "Cue only", icon=False)]
    assert c.post("/api/copy", json=wanted).status_code == 200
    ours = {x["n"]: x for x in account.new["course_points"] if x["t"] == "Danger"}
    assert set(ours) == {"Railroad tracks", "Cue only"}
    where = at(2000, 0)
    assert haversine_m(ours["Railroad tracks"]["y"], ours["Railroad tracks"]["x"], *where) < 16
    order = [x["i"] for x in account.new["course_points"]]
    assert order == sorted(order)
    icons = [(p["name"], round(p["lat"], 5)) for p in account.new["points_of_interest"] if p["type"] == "caution"]
    assert icons == [("Railroad tracks", round(where[0], 5)), ("Icon only", round(at(2500, 0)[0], 5))]
    assert len(account.new["points_of_interest"]) == 6  # with the four of the original

    account.new = None
    wanted.update(attempt="b" * 32, crossings=[crossing(2000, 2000, 500, "Railroad tracks")])
    r = c.post("/api/copy", json=wanted)
    assert r.status_code == 422 and "not on the new line" in r.json()["detail"] and account.new is None


def test_controls_without_an_icon_get_one():
    account = Account()
    c = visitor(account)
    icon = lambda x, y, text: {"lat": at(x, y)[0], "lon": at(x, y)[1], "text": text}
    wanted = request_for(c)
    before = len(account.original["points_of_interest"])
    wanted["control_icons"] = [icon(2000, 0, " Control 7:\n Cafe & bar "), icon(2500, 0, " \t ")]
    assert c.post("/api/copy", json=wanted).status_code == 200
    ours = account.new["points_of_interest"][before:]
    assert [(p["name"], p["type"]) for p in ours] == [("Control 7: Cafe & bar", "control"), ("Control", "control")]
    assert all(haversine_m(p["lat"], p["lng"], *at(x, 0)) < 1 for p, x in zip(ours, (2000, 2500)))
    assert not any("Control 7" in x["n"] for x in account.new["course_points"])  # only an icon

    account.new = None
    wanted.update(attempt="b" * 32, control_icons=[icon(2000, 500, "Control 7")])
    r = c.post("/api/copy", json=wanted)
    assert r.status_code == 422 and "not on the new line" in r.json()["detail"] and account.new is None
    wanted.update(attempt="c" * 32, control_icons=[icon(2000, 0, "x" * 129)])
    assert c.post("/api/copy", json=wanted).status_code == 400


def test_a_crossing_is_put_on_the_right_pass():
    from routekeeper.web.copy import Crossing, _crossing_cues
    track = route_json([(0, 0), (5000, 0), (0, 0)])["track_points"]
    for p, d in zip(track, track_along(track)):
        p["d"] = float(d)
    lat, lon = at(1000, 0)
    cues = _crossing_cues(track, [Crossing(m, lat, lon, "x", True, False) for m in (1040, 8950)])
    assert [x["d"] for x in cues] == pytest.approx([1000, 9000], abs=20)


def test_a_comparison_tells_which_cues_and_icons_there_are():
    found = compare(visitor(Account()), [("r.gpx", gpx(DETOUR))]).json()
    assert [(x["text"], x["type"]) for x in found["cues"]][:2] == [("Main St", "Straight"), ("Keep going on Main St", "Right")]
    assert found["cues"][0]["at_m"] == pytest.approx(1000, abs=15)
    assert [(x["text"], x["type"]) for x in found["icons"]][1:3] == [("Bridge cafe", "food"), ("Control 2", "control")]


def test_the_line_joins_the_route_exactly():
    # A long straight road with only two vertices: the change must not cut across it.
    track = [{"x": at(x, y)[1], "y": at(x, y)[0]} for x, y in [(0, 0), (10_000, 0), (10_000, 5000)]]
    path = [list(at(x, y)) for x, y in [(4010, 8), (4000, 300), (6000, 300), (5990, -9)]]
    s = splice_track(track, [Replacement(4000, 6000, path)])
    xy = PROJ.to_xy([p["y"] for p in s.track], [p["x"] for p in s.track]).round()
    assert xy.tolist() == [[0, 0], [4000, 0], [4000, 300], [6000, 300], [6000, 0], [10000, 0], [10000, 5000]]
    assert s.length_m == pytest.approx(15_600, abs=20)


def test_wobble_is_straightened_and_corners_stay():
    rng = np.random.default_rng(3)
    x = np.arange(0, 2001, 25.0)
    line = np.vstack([np.c_[x, np.zeros(len(x))], np.c_[np.full(len(x), 2000.0), x]])
    kept = simplify(line + np.clip(rng.normal(0, 1.5, line.shape), -4, 4), 5.0)
    assert len(kept) <= 6 and min(np.hypot(*(line[kept] - [2000, 0]).T)) < 30
    assert simplify(np.array([[0, 0], [500, 0], [0, 0.0]]), 5).tolist() == [0, 1, 2]


def test_cues_stay_on_the_right_pass_when_the_track_is_thinned():
    way = [(0, 0), (5000, 0), (0, 0)]
    sent = route_json(way)["track_points"]
    stored = sent[::4] + [sent[-1]]
    placed = place_cues([{"i": 50, "t": "Generic", "n": "out"}, {"i": len(sent) - 51, "t": "Generic", "n": "back"}], sent, stored)
    assert [c["n"] for c in placed] == ["out", "back"]
    assert [c["d"] for c in placed] == pytest.approx([1000, 9000], abs=150)  # thinning cut the far end off


def test_places_do_not_drift_on_a_long_route():
    # 330 km north: the matcher's flat distances are off by far more than a few metres here.
    way = [(0, 0), (0, 330_000)]
    route = route_json(way)
    result = run_compare(route, [ride([(0, 0), (0, 320_000), (600, 320_000), (600, 321_000), (0, 321_000), (0, 330_000)], speed=20)])
    d, = result.deviations
    lat, lon = at(0, 320_000)
    along = track_along(route["track_points"])
    track_lat = [p["y"] for p in route["track_points"]]
    assert abs(np.interp(d.route_from_m, along, track_lat) - lat) * 111_000 < 40
    assert result.route_length_m == pytest.approx(along[-1], abs=1)


@pytest.mark.parametrize("fail, visible_ok, cues_ok", [("visibility", False, True), ("course_points", True, False)])
def test_problems_after_the_upload_are_reported_with_the_link(fail, visible_ok, cues_ok):
    account = Account(fail=[fail])
    c = visitor(account)
    copy = c.post("/api/copy", json=request_for(c, private=True)).json()
    assert (copy["url"][-3:], copy["visibility_ok"], copy["cues_ok"]) == ("777", visible_ok, cues_ok)


@pytest.mark.parametrize("default, ok", [("public", True), ("private", False)])
def test_a_public_copy_that_cannot_be_made_public(default, ok):
    # No problem when the account makes its routes public anyway.
    account = Account(fail=["visibility"], default=default)
    c = visitor(account)
    assert c.post("/api/copy", json=request_for(c)).json()["visibility_ok"] is ok


@pytest.mark.parametrize("change, status, text", [
    ({"length_m": 9000.0}, 409, "changed since"),
    ({"name": "  "}, 400, "name"),
    ({"changes": []}, 400, "not valid"),
    ({"changes": [{"from_m": 5000, "to_m": 4000, "ride_line": [[41.9, -87.7], [41.9, -87.7]]}]}, 422, "by hand"),
    ({"changes": [{"from_m": 4000, "to_m": 5000, "ride_line": [[42.9, -87.7], [41.9, -87.7]]}]}, 422, "does not join"),
    ({"changes": [{"from_m": 4000, "to_m": 5000, "ride_line": [["x", 1], [1, 1]]}]}, 400, "not valid"),
    ({"route": "nope"}, 400, "not valid"),
])
def test_refused_before_anything_is_created(change, status, text):
    account = Account()
    c = visitor(account)
    r = c.post("/api/copy", json=request_for(c, **change))
    assert r.status_code == status and text in r.json()["detail"], r.text
    assert account.new is None


def test_needs_a_sign_in_and_json():
    account = Account()
    c = visitor(account, signed_in=False)
    body = request_for(c)
    assert c.post("/api/copy", json=body).status_code == 401
    sign_in(c)
    r = c.post("/api/copy", content=json.dumps(body), headers={"content-type": "text/plain"})
    assert r.status_code == 415 and account.new is None


@pytest.mark.parametrize("fail, status, text", [("create", 403, "does not let"), ("duplicate", 422, "already in your account")])
def test_ridewithgps_refusals(fail, status, text):
    c = visitor(Account(fail=[fail]))
    r = c.post("/api/copy", json=request_for(c))
    assert r.status_code == status and text in r.json()["detail"], r.text


def test_a_repeated_request_makes_one_route():
    account = Account()
    with visitor(account) as c, ThreadPoolExecutor(3) as pool:  # `with`: one event loop, as on a real server
        body = request_for(c)
        together = list(pool.map(lambda _: c.post("/api/copy", json=body), range(3)))
        later = c.post("/api/copy", json=body)
        account.pending = 2
        other = c.post("/api/copy", json={**body, "attempt": "b" * 32})
    assert {r.status_code for r in [*together, later]} == {200} and all(r.json() == later.json() for r in together)
    assert other.status_code == 200 and account.log.count(("POST", "/api/v1/routes")) == 2  # one for each attempt


def test_not_told_who_can_see_it_counts_as_a_problem():
    account = Account()
    c = visitor(account)
    answer = Account.__call__

    def forgetful(r):
        out = answer(account, r)
        if account.new:
            account.new.pop("visibility", None)
            if r.url.path == "/api/v1/routes/777.json":
                out = httpx.Response(200, json={"route": account.new})
        return out
    c = visitor(forgetful)
    assert c.post("/api/copy", json=request_for(c, private=True)).json()["visibility_ok"] is False


def test_an_unexpected_failure_does_not_invite_a_blind_retry(monkeypatch):
    c = visitor(Account())
    body = request_for(c)
    monkeypatch.setattr("routekeeper.web.app.send_copy", lambda *a: 1 / 0)
    r = c.post("/api/copy", json=body)
    assert r.status_code == 500 and "before you try again" in r.json()["detail"]


def test_an_upload_that_never_finishes():
    c = visitor(Account(pending=10**6))
    r = c.post("/api/copy", json=request_for(c))
    assert r.status_code == 504 and "check who can see it" in r.json()["detail"]


def test_sign_in_from_another_tab():
    c = visitor(Account(), signed_in=False)
    state = re.search(r"state=([^&]+)", c.get("/api/rwgps/login?tab=1").headers["location"])[1]
    assert c.get("/api/rwgps/callback", params={"code": "good", "state": state}).headers["location"].endswith("/?signin=done")


def test_unanswered_upload():
    def down(r):
        raise httpx.ReadTimeout("slow")
    with pytest.raises(RwgpsError, match="may have been made"):
        RwgpsClient(bearer="tok", transport=httpx.MockTransport(down)).create_route(b"", "n", "")


@pytest.mark.parametrize("way, repeat", [
    ([(0, 0), (4000, 0), (3850, 0), (8000, 0)], True),              # the line doubles back on itself
    ([(0, 0), (4000, 0), (4000, 600), (4000, 0), (8000, 0)], False),  # a leg the rider left out
])
def test_a_route_that_doubles_back_is_told_from_a_skipped_leg(way, repeat):
    from routekeeper.geo.clean import clean_ride
    from routekeeper.web.present import comparison
    route, rode = route_json(way), clean_ride([ride([(0, 0), (8000, 0)])])
    from routekeeper.compare import compare_ride
    d, = comparison(route, "1", rode, compare_ride(route, rode), None, None)["differences"]
    assert (d["kind"], d["repeat"]) == ("skip", repeat)


class Flaky(Account):
    """The first tries to add the cues get no answer."""

    def __init__(self, times, **kw):
        super().__init__(**kw)
        self.left = times

    def __call__(self, r):
        if r.method == "PUT" and b"course_points" in r.content and self.left:
            self.left -= 1
            self.log.append((r.method, r.url.path))
            return httpx.Response(503)
        return super().__call__(r)


@pytest.mark.parametrize("times, ok", [(1, True), (2, True), (3, False)])
def test_the_cues_are_sent_again_when_that_fails(times, ok):
    account = Flaky(times)
    c = visitor(account)
    r = c.post("/api/copy", json=request_for(c))
    assert r.status_code == 200 and r.json()["cues_ok"] is ok
    assert bool(account.new["course_points"]) is ok
    assert sum(m == "POST" and p == "/api/v1/routes" for m, p in account.log) == 1  # never a second route


def test_the_link_of_a_stop_is_kept_with_its_description():
    from routekeeper.web.copy import _stops
    stops = _stops({"points_of_interest": [
        {"name": "Cafe", "type": "food", "lat": 41.9, "lng": -87.7, "description": "Open late", "url": "https://example.com/cafe"},
        {"name": "Tap", "type": "water", "lat": 41.9, "lng": -87.7, "url": "javascript:1"}]})
    assert [s["description"] for s in stops] == ["Open late\nhttps://example.com/cafe", ""]


def test_the_address_of_ridewithgps_own_record_of_a_stop_is_not_a_link_for_riders():
    from routekeeper.web.copy import _stops
    own = "https://ridewithgps.com/api/v1/points_of_interest/123.json"
    stop = {"type": "caution", "lat": 41.9, "lng": -87.7, "url": own}
    stops = _stops({"points_of_interest": [
        {**stop, "name": "Tracks", "description": None}, {**stop, "name": "Rough road", "description": "For a mile"},
        {**stop, "name": "Copied before", "description": f"For a mile\n{own}"}]})
    assert [s["description"] for s in stops] == ["", "For a mile", "For a mile"]


def test_crossings_on_both_passes_near_a_turnaround_get_a_cue_each():
    from routekeeper.web.copy import Crossing, _crossing_cues
    track = route_json([(0, 0), (1000, 0), (0, 0)])["track_points"]
    for p, d in zip(track, track_along(track)):
        p["d"] = float(d)
    lat, lon = at(960, 0)
    # The page measures a few metres differently.
    cues = _crossing_cues(track, [Crossing(m, lat, lon, "Tracks", True, False) for m in (955, 1046)])
    assert [round(c["d"]) for c in cues] == [pytest.approx(960, abs=12), pytest.approx(1040, abs=12)]


def test_cues_carry_the_distance_that_ridewithgps_shows():
    sent = route_json([(0, 0), (5000, 0)])["track_points"]
    stored = [{**p, "d": float(m) * 1.002} for p, m in zip(sent, track_along(sent))]
    i = len(sent) // 2
    [cue] = place_cues([{"i": i, "x": sent[i]["x"], "y": sent[i]["y"], "d": 0.0, "t": "Left", "n": "x"}], sent, stored)
    assert cue["d"] == pytest.approx(stored[i]["d"], abs=0.1)


def test_road_names_follow_a_line_that_loses_its_wobble():
    from routekeeper.web.copy import Change, _length, _steady_change
    x = np.arange(0, 4000, 5.0)
    line = PROJ.to_latlon(np.c_[x, 4 * np.sin(x / 8)]).tolist()
    whole = _length(line)
    steady, [(a, b, name)] = _steady_change(Change(0, 4000, line, False, [(whole / 2, whole, "Oak St")]))
    assert _length(steady) < whole - 50
    assert (a, b, name) == (pytest.approx(_length(steady) / 2), pytest.approx(_length(steady)), "Oak St")
