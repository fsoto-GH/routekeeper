import json
import threading
from urllib.parse import parse_qs, urlparse

import anyio
import httpx
import pytest
from starlette.testclient import TestClient

from routekeeper.web.app import create_app
from routekeeper.web.config import Settings
from routekeeper.web.limits import RateLimiter
from routekeeper.web.present import route_summary, short_name

from synth import PROJ, ride, route_json

WAY = [(0, 0), (6000, 0), (6000, 4000)]
DETOUR = [(0, 0), (4000, 0), (4000, 500), (5000, 500), (5000, 0), (6000, 0), (6000, 4000)]
OAUTH = dict(client_id="id", client_secret="shh", session_secret="s" * 32)


def gpx(waypoints=DETOUR):
    pts = "".join(f'<trkpt lat="{f.lat:.6f}" lon="{f.lon:.6f}"><time>{f.time:%Y-%m-%dT%H:%M:%SZ}</time></trkpt>'
                  for f in ride(waypoints)[0])
    return f'<gpx version="1.1" creator="t"><trk><trkseg>{pts}</trkseg></trk></gpx>'.encode()


class Rwgps:
    """A stand-in for ridewithgps.com: route 11111 is public, 22222 is private."""

    def __init__(self):
        self.calls = []

    def __call__(self, r: httpx.Request) -> httpx.Response:
        self.calls.append(r)
        path, bearer = r.url.path, r.headers.get("authorization")
        route = {**route_json(WAY), "name": "Test route"}
        if path == "/routes/11111.json" or (bearer == "Bearer tok" and path in ("/api/v1/routes/11111.json", "/api/v1/routes/22222.json")):
            return httpx.Response(200, json=route if path.startswith("/routes") else {"route": route})
        if path == "/oauth/token.json":
            ok = json.loads(r.content)["code"] == "good"
            return httpx.Response(200 if ok else 400, json={"access_token": "tok"} if ok else {})
        if path == "/oauth/revoke.json":
            return httpx.Response(200, json={})
        if bearer == "Bearer tok" and path == "/api/v1/users/current.json":
            return httpx.Response(200, json={"user": {"id": 1, "name": "Alex Rider"}})
        if bearer == "Bearer tok" and path == "/api/v1/trips.json":
            return httpx.Response(200, json={
                "trips": [{"id": 7, "name": "Pre-ride", "departed_at": "2026-06-01T23:30:00-05:00", "distance": 10000}],
                "meta": {"pagination": {"next_page_url": None if r.url.params["page"] == "2" else "x"}}})
        if bearer == "Bearer tok" and path == "/api/v1/trips/7.json":
            return httpx.Response(200, json={"trip": {
                "name": "Pre-ride", "departed_at": "2026-06-01T23:30:00-05:00",
                "track_points": [{"x": f.lon, "y": f.lat, "t": f.time.timestamp()} for f in ride(DETOUR)[0]]}})
        return httpx.Response(401 if bearer else 404)


def site(**settings):
    up = Rwgps()
    return TestClient(create_app(Settings(**settings), httpx.MockTransport(up)), follow_redirects=False,
                      base_url="http://localhost:8000"), up


def sign_in(c, code="good"):
    state = parse_qs(urlparse(c.get("/api/rwgps/login").headers["location"]).query)["state"][0]
    return c.get("/api/rwgps/callback", params={"code": code, "state": state})


def compare(c, files=(("ride.gpx", None),), **data):
    return c.post("/api/compare", data={"route": "11111", **data},
                  files=[("files", (n, gpx() if b is None else b)) for n, b in files])


def test_compare_an_upload_without_signing_in():
    c, up = site()
    r = compare(c)
    assert r.status_code == 200, r.text
    body = r.json()
    assert [d["kind"] for d in body["differences"]] == ["detour"]
    d = body["differences"][0]
    assert d["ride_m"] == pytest.approx(2000, abs=80) and d["route_m"] == pytest.approx(1000, abs=40)
    assert len(d["ride_line"]) > 10 and len(d["route_line"]) > 10
    assert d["near"]["name"] == "Start"
    assert body["ride"]["date"] == "2026-06-01" and body["route"]["name"] == "Test route"
    assert r.headers["cache-control"] == "no-store" and "default-src 'self'" in r.headers["content-security-policy"]
    # The preview and the comparison read the route once between them.
    c.get("/api/routes/11111")
    assert [x.url.path for x in up.calls] == ["/routes/11111.json"]


@pytest.mark.parametrize("files, data, status, text", [
    ([], {}, 400, "Choose one ride"),
    ([("ride.gpx", None)], {"trip": "7"}, 400, "Choose one ride"),
    ([("ride.gpx", None)], {"route": "nonsense"}, 400, "not a RideWithGPS route link"),
    ([], {"trip": "7"}, 401, "Connect RideWithGPS"),
    ([("ride.tcx", b"x")], {}, 422, "not a GPX or FIT"),
    ([("ride.gpx", b"<gpx")], {}, 422, "could not be read"),
    ([("ride.fit", b"garbage")], {}, 422, "could not be read"),
    ([("ride.gpx", b'<gpx version="1.1" creator="t"></gpx>')], {}, 422, "no GPS points"),
    ([("ride.gpx", gpx([(50000, 50000), (56000, 50000)]))], {}, 422, "does not follow this route"),
    ([(f"{i}.gpx", b"x") for i in range(6)], {}, 400, ""),
    ([("ride.gpx", None)], {"route": "22222"}, 404, "No such route"),
])
def test_bad_requests_get_a_sentence(files, data, status, text):
    c, _ = site()
    r = compare(c, files, **data)
    assert r.status_code == status, r.text
    assert text in r.json()["detail"]


@pytest.mark.parametrize("lat", ["nan", "95"])
def test_broken_points_are_ignored(lat):
    c, _ = site()
    data = gpx().replace(b"<trkseg>", f'<trkseg><trkpt lat="{lat}" lon="1"/>'.encode())
    assert compare(c, [("ride.gpx", data)]).status_code == 200


def test_size_limits():
    c, up = site(max_file_bytes=1000, max_total_bytes=5000)
    assert compare(c, [("ride.gpx", b"x" * 2000)]).status_code == 413
    assert compare(c, [("ride.gpx", b"x" * 200_000)]).status_code == 413
    # Without a declared length the body is cut off while it is read.
    head = b'--b\r\nContent-Disposition: form-data; name="files"; filename="a.gpx"\r\n\r\n'
    r = c.post("/api/compare", content=iter([head] + [b"x" * 50_000] * 10), headers={"content-type": "multipart/form-data; boundary=b"})
    assert r.status_code == 413 and "too large" in r.json()["detail"]
    assert up.calls == []


def test_comparisons_are_rate_limited():
    c, _ = site()
    codes = [c.post("/api/compare", data={"route": "x"}).status_code for _ in range(11)]
    assert codes == [400] * 10 + [429]
    r = c.post("/api/compare", data={"route": "x"})
    assert 0 < int(r.headers["retry-after"]) <= 600 and r.json()["detail"]


def test_visitors_are_told_apart_by_the_configured_header_only():
    c, _ = site(client_ip_header="cf-connecting-ip")
    post = lambda ip, **h: c.post("/api/compare", data={"route": "x"}, headers={"cf-connecting-ip": ip, **h}).status_code
    assert [post("2001:db8::1") for _ in range(10)] == [400] * 10
    assert post("2001:db8::2") == 429  # the same /64
    assert post("203.0.113.9") == 400
    c, _ = site()
    codes = [c.post("/api/compare", data={"route": "x"}, headers={"x-forwarded-for": f"203.0.113.{i}"}).status_code for i in range(11)]
    assert codes[-1] == 429  # an invented address does not help


def test_rate_limiter_window():
    now = [0.0]
    lim = RateLimiter(2, 10, clock=lambda: now[0], max_keys=2)
    assert [lim.hit("a"), lim.hit("a"), lim.hit("a")] == [0, 0, 10]
    now[0] = 10.5
    assert lim.hit("a") == 0
    for k in "bcd":
        lim.hit(k)
    assert len(lim._hits) == 2


def test_rides_can_be_found_by_name():
    c, up = site(**OAUTH)
    sign_in(c)
    assert c.get("/api/rides", params={"name": " Pre & ride "}).status_code == 200
    assert up.calls[-1].url.params["name"] == "Pre & ride"
    c.get("/api/rides")
    assert "name" not in up.calls[-1].url.params


def test_sign_in_rides_and_sign_out():
    c, up = site(**OAUTH)
    assert c.get("/api/session").json() == {"can_connect": True, "connected": False, "name": None}
    assert c.get("/api/rides").status_code == 401
    assert "connect RideWithGPS first" in c.get("/api/routes/22222").json()["detail"]
    r = sign_in(c)
    assert r.headers["location"] == "http://localhost:8000/"
    cookie = next(v for v in r.headers.get_list("set-cookie") if v.startswith("rk_session"))
    assert "HttpOnly" in cookie and "samesite=lax" in cookie.lower() and "tok" not in cookie.split(";")[0].split("=", 1)[1][:3]
    assert c.get("/api/session").json() == {"can_connect": True, "connected": True, "name": "Alex Rider"}
    rides = c.get("/api/rides").json()
    assert rides == {"rides": [{"id": "7", "name": "Pre-ride", "date": "2026-06-01", "length_m": 10000}], "next_page": 2}
    assert c.get("/api/rides?page=2").json()["next_page"] is None
    assert c.get("/api/routes/22222").json()["name"] == "Test route"
    body = c.post("/api/compare", data={"route": "22222", "trip": "7"}).json()
    assert body["ride"]["name"] == "Pre-ride" and [d["kind"] for d in body["differences"]] == ["detour"]
    assert c.post("/api/rwgps/logout").status_code == 204
    assert up.calls[-1].url.path == "/oauth/revoke.json"
    assert c.get("/api/session").json()["connected"] is False


def test_private_routes_do_not_leak_between_visitors():
    app = create_app(Settings(**OAUTH), httpx.MockTransport(Rwgps()))
    owner, stranger = (TestClient(app, base_url="http://localhost:8000", follow_redirects=False) for _ in range(2))
    sign_in(owner)
    assert owner.get("/api/routes/22222").status_code == 200
    assert stranger.get("/api/routes/22222").status_code == 404


@pytest.mark.parametrize("tamper", ["state", "code", "cookie"])
def test_failed_sign_in(tamper):
    c, _ = site(**OAUTH)
    if tamper == "code":
        r = sign_in(c, "bad")
    else:
        if tamper == "state":
            c.get("/api/rwgps/login")
        r = c.get("/api/rwgps/callback", params={"code": "good", "state": "made-up"})
    assert r.headers["location"].endswith("/?signin=failed")
    assert c.get("/api/session").json()["connected"] is False


def test_expired_token_says_so():
    c, _ = site(**OAUTH)
    sign_in(c)
    app = create_app(Settings(**OAUTH), httpx.MockTransport(lambda r: httpx.Response(401)))
    later = TestClient(app, base_url="http://localhost:8000", cookies=c.cookies)
    r = later.get("/api/rides")
    assert r.status_code == 401 and "expired" in r.json()["detail"]


def test_a_cookie_from_another_secret_is_ignored():
    c, _ = site(**OAUTH)
    sign_in(c)
    other = create_app(Settings(**{**OAUTH, "session_secret": "z" * 32}), httpx.MockTransport(Rwgps()))
    assert TestClient(other, base_url="http://localhost:8000", cookies=c.cookies).get("/api/session").json()["connected"] is False


def test_personal_token_is_local_only():
    env = {"ROUTEKEEPER_LOCAL": "1", "RWGPS_API_KEY": "k", "RWGPS_AUTH_TOKEN": "t"}
    assert Settings.from_env(env).personal
    assert not Settings.from_env({k: v for k, v in env.items() if k != "ROUTEKEEPER_LOCAL"}).personal
    with pytest.raises(RuntimeError):
        Settings.from_env({**env, "PUBLIC_URL": "https://example.org"})
    assert "shh" not in repr(Settings(**OAUTH))


@pytest.mark.parametrize("label, name", [  # as they are written on a real route
    ('Control Photo: Monroe Harbor. 400 E Monroe, Chicago IL; photo of "Juicy Juice."', "Monroe Harbor"),
    ("Control : Casey's on right, 1301 E Main St, Griffith IN", "Casey's"),
    ("Control: Amstar gas station on left 878 Broadway Ave Chesterton, IN", "Amstar gas station"),
    ("Control Open: McDonalds turn right on Lincoln Highway 33, 1706 Elkhart Rd Goshen, IN", "McDonalds"),
    ("Control: Circle K  106 Broad St Montpelier,OH (24 hours)", "Circle K"), ("Control:: Taco Bell 1462 N Shoop Ave", "Taco Bell"),
    ("Photo control at Stone Arch Bridge", "Stone Arch Bridge"), ("Control Open Range Cafe", "Open Range Cafe"),
    ("Control: 7-Eleven on right", "7-Eleven"), ("Control: 105 W Main St, Eagle", "105 W Main St"),
    ("Controls Inc", "Controls Inc"),
])
def test_a_control_goes_by_the_name_of_its_place(label, name):
    assert short_name(label) == name


@pytest.mark.parametrize("label", ["", " ", "Control", "Control:", "Control Photo", "CONTROL - ", "Photo control", "Checkpoint", "...", "Control: ."])
def test_a_control_without_a_name_is_never_empty(label):
    assert short_name(label) == short_name(label, None) == short_name(label, "https://example.com") == "Control"
    assert short_name(label, "Casey's, 12 Main St") == "Casey's"


def test_an_unnamed_control_takes_the_name_of_its_icon():
    lat, lon = (float(v) for v in PROJ.to_latlon([(3000.0, 0.0)])[0])
    r = route_json(WAY, cues=[{"x": lon, "y": lat, "i": 150, "t": "Control", "n": "Control"}],
                   pois=[{"lat": lat, "lng": lon, "name": "Control: Cafe", "poi_type_name": "control"}])
    assert [c["name"] for c in route_summary(r, "1")["controls"]] == ["Cafe"]


def test_control_names_and_duplicates():
    assert short_name("Control 2: Walgreen's on right, 2155 Randall Rd") == "Control 2"
    assert short_name("Harvard, IL") == "Harvard"
    assert short_name("Checkpoint 3 - bridge") == "Checkpoint 3"
    lat, lon = (float(v) for v in PROJ.to_latlon([(3000.0, 0.0)])[0])
    r = route_json(WAY, cues=[{"x": lon, "y": lat, "i": 150, "t": "Control", "n": "Control 1: cafe"},
                              {"x": lon, "y": lat, "i": 151, "t": "Generic", "n": "Depart control and continue"}],
                   pois=[{"lat": lat, "lng": lon, "name": "Cafe", "poi_type_name": "control"}])
    found = route_summary(r, "1")["controls"]
    assert [(c["name"], round(c["at_m"], -2)) for c in found] == [("Control 1", 3000)]


def test_an_expired_sign_in_still_reads_public_routes_and_is_cleared():
    c, up = site(**OAUTH)
    sign_in(c)
    expired = httpx.MockTransport(lambda r: httpx.Response(401) if r.headers.get("authorization") else up(r))
    later = TestClient(create_app(Settings(**OAUTH), expired), base_url="http://localhost:8000", cookies=c.cookies)
    assert later.get("/api/session").json()["connected"] is True
    r = later.get("/api/routes/11111")
    assert r.status_code == 200 and "rk_session=" in r.headers["set-cookie"] and "Max-Age=0" in r.headers["set-cookie"]
    again = TestClient(create_app(Settings(**OAUTH), expired), base_url="http://localhost:8000", cookies=c.cookies)
    r = again.get("/api/routes/22222")
    assert r.status_code == 401 and "expired" in r.json()["detail"]


def test_personal_mode_answers_only_this_computer():
    s = Settings(local=True, api_key="k", auth_token="t")
    here = TestClient(create_app(s, httpx.MockTransport(Rwgps())), base_url="http://localhost:8000", client=("127.0.0.1", 5))
    assert here.get("/api/session").json()["connected"] is True
    assert here.get("/api/session", headers={"host": "evil.example:8000"}).status_code == 400
    lan = TestClient(create_app(s, httpx.MockTransport(Rwgps())), base_url="http://localhost:8000", client=("192.168.1.9", 5))
    assert lan.get("/api/session").status_code == 403


def test_other_errors_are_sentences_too():
    c, _ = site(**OAUTH)
    r = c.get("/api/rides?page=abc")
    assert r.status_code == 400 and isinstance(r.json()["detail"], str)
    assert c.get("/api/routes/" + "9" * 5000).status_code == 400
    assert c.get("/api/nothing").json()["detail"]
    assert "set-cookie" not in c.post("/api/rwgps/logout").headers


def test_a_slow_comparison_is_stopped():
    c, _ = site(compare_seconds=0.01)
    r = compare(c)
    assert r.status_code == 422 and "too long" in r.json()["detail"]
    assert c.get("/healthz").json() == {"ok": True}


@pytest.mark.parametrize("utc, lon, day", [
    ("2026-07-02T05:30:00", -87.7, "2026-07-02"),  # 00:30 in Chicago, in summer
    ("2026-07-02T04:30:00", -87.7, "2026-07-01"),
    ("2026-01-02T05:30:00", -87.7, "2026-01-01"),  # 23:30 in winter
])
def test_the_day_of_a_ride_follows_summer_time(utc, lon, day):
    from datetime import datetime, timezone
    from routekeeper.geo.core import Fix
    from routekeeper.web.work import _local_date
    assert str(_local_date(Fix(41.9, lon, datetime.fromisoformat(utc).replace(tzinfo=timezone.utc)))) == day


def test_who_leaves_the_queue_makes_room():
    """One comparison runs and one waits. When the waiting visitor leaves, the next one can wait."""
    held = threading.Event()
    rwgps = Rwgps()

    def slow(r):
        held.wait(20)
        return rwgps(r)
    app = create_app(Settings(compare_at_once=1, compare_waiting=1), httpx.MockTransport(slow))
    ask = httpx.Request("POST", "http://localhost:8000/api/compare", data={"route": "11111"}, files=[("files", ("r.gpx", gpx()))])
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http", "path": "/api/compare",
             "raw_path": b"/api/compare", "query_string": b"", "root_path": "", "server": ("localhost", 8000), "client": ("127.0.0.1", 1),
             "headers": [(k.lower(), v) for k, v in ask.headers.raw]}
    body = ask.read()

    async def visit(seen, gone, settled):
        """`gone` is when this visitor closes the page. `settled` is when the server has begun to look out for that."""
        sent = False

        async def receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": body, "more_body": False}
            settled.set()
            if not gone.is_set():
                await gone.wait()
            return {"type": "http.disconnect"}

        async def send(message):
            if message["type"] == "http.response.start":
                seen.append(message["status"])
        await app(dict(scope), receive, send)

    async def play():
        first, second, third = [], [], []
        stay, leave = anyio.Event(), anyio.Event()
        reads, waits, waits_too, left = (anyio.Event() for _ in range(4))

        async def second_visit():
            await visit(second, leave, waits)
            left.set()
        try:
            with anyio.fail_after(30):
                async with anyio.create_task_group() as tasks:
                    tasks.start_soon(visit, first, stay, reads)
                    await reads.wait()
                    tasks.start_soon(second_visit)
                    await waits.wait()
                    await visit(third, stay, anyio.Event())
                    assert third == [503]  # no room
                    leave.set()
                    await left.wait()
                    third.clear()
                    tasks.start_soon(visit, third, stay, waits_too)
                    await waits_too.wait()
                    assert third == []  # waiting now
                    held.set()
        finally:
            held.set()
        assert first == [200] and third == [200]
    anyio.run(play)


def test_the_log_says_why_a_ride_has_too_many_points(caplog):
    c, _ = site(max_points=100)
    r = compare(c)
    assert r.status_code == 422 and r.json()["detail"] == "That ride has too many points to compare."
    assert [x.getMessage() for x in caplog.records if x.name == "routekeeper"] == ["Ride refused: more than 100 points"]


def test_both_limits_say_what_they_found(monkeypatch):
    from routekeeper.geo.core import TooManyPoints
    from routekeeper.web import work
    points = [{"x": -87.7 + i / 1000, "y": 41.9, "t": 1_780_000_000 + 60 * i} for i in range(50)]
    route = {"track_points": points}
    with pytest.raises(TooManyPoints) as e:
        work.crunch(route, "1", [], route, None, 49)
    assert e.value.found == "50 points, limit 49"
    monkeypatch.setattr(work, "MAX_CLEAN_POINTS", 10)
    with pytest.raises(TooManyPoints, match="^that ride has too many points to compare$") as e:
        work.crunch(route, "1", [], route, None, 500)
    assert e.value.found.endswith(" points after cleaning, limit 10")


@pytest.mark.parametrize("value, at_once", [(None, 2), ("", 2), ("1", 1), (" 3 ", 3), ("0", 1), ("two", 2), ("-1", 2)])
def test_how_many_comparisons_run_at_once(value, at_once):
    assert Settings.from_env({} if value is None else {"COMPARE_AT_ONCE": value}).compare_at_once == at_once
