"""Phase 0 spike: what can the RwGPS API actually do to a route?

Answers, against a throwaway route this script creates itself:
  Q1  Does PUT /api/v1/routes/{id} with a file replace the track?
      What happens to cues and POIs (do controles stay attached to the cue
      sheet); are S/R/e recomputed?
  Q2  Does a cue PUT with our own i values round-trip?  Which `t` values and
      the `_e` flag survive?
  Q3  (opt-in) Can this account edit a club-owned route?  Writes the route's
      own name back unchanged.

Usage (from routekeeper/backend so the venv has httpx):
  set RWGPS_API_KEY=...  and  RWGPS_AUTH_TOKEN=...   (Basic auth, personal account)
  .venv\\Scripts\\python ..\\spikes\\rwgps_spike.py [--route ID] [--club-route ID] [--keep]

--route reuses a throwaway route left by an earlier run instead of uploading a
new one.  It is refused unless the route's name starts with "routekeeper spike".

Every request and response is saved under spikes/out/ for the write-up.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from pathlib import Path

import httpx

BASE = "https://ridewithgps.com"
OUT = Path(__file__).resolve().parent / "out"

# A 6 km out-and-back-ish line in a quiet grid (Chicago suburbs), plus a detour version.
LAT0, LON0 = 41.8500, -87.9500


def _pt(x_m: float, y_m: float) -> tuple[float, float]:
    lat = LAT0 + y_m / 111_320.0
    lon = LON0 + x_m / (111_320.0 * math.cos(math.radians(LAT0)))
    return lat, lon


def _line(waypoints, step=25.0):
    pts = []
    for (x0, y0), (x1, y1) in zip(waypoints, waypoints[1:]):
        n = max(1, int(math.hypot(x1 - x0, y1 - y0) / step))
        pts += [_pt(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n) for k in range(n)]
    pts.append(_pt(*waypoints[-1]))
    return pts


def _gpx(points, name, pois=()) -> bytes:
    wpts = "".join(f'<wpt lat="{la:.6f}" lon="{lo:.6f}"><name>{label}</name><cmt>control</cmt></wpt>'
                   for label, (la, lo) in pois)
    body = "".join(f'<trkpt lat="{la:.6f}" lon="{lo:.6f}"/>' for la, lo in points)
    return (f'<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="routekeeper-spike" '
            f'xmlns="http://www.topografix.com/GPX/1/1">{wpts}<trk><name>{name}</name><trkseg>{body}'
            f"</trkseg></trk></gpx>").encode()


SPIKE_NAME = "routekeeper spike"  # only routes with this name prefix are ever edited or deleted

# Controles 20 m off the road: before, inside and after the section the detour replaces.
POIS = [("spike before", _pt(500, 20)), ("spike inside", _pt(1500, 20)), ("spike after", _pt(3020, 1500))]

ORIGINAL = [(0, 0), (3000, 0), (3000, 3000)]
DETOUR = [(0, 0), (1000, 0), (1000, 400), (2000, 400), (2000, 0), (3000, 0), (3000, 3000)]


class Api:
    def __init__(self, key: str, token: str):
        self.c = httpx.Client(base_url=BASE, timeout=60, headers={
            "x-rwgps-api-key": key, "x-rwgps-auth-token": token, "Accept": "application/json"})
        self.n = 0

    def call(self, label: str, method: str, path: str, **kw) -> httpx.Response:
        r = self.c.request(method, path, **kw)
        self.n += 1
        try:
            body = r.json()
        except ValueError:
            body = r.text[:2000]
        (OUT / f"{self.n:02d}_{label}.json").write_text(json.dumps(
            {"request": f"{method} {path}", "status": r.status_code, "body": body}, indent=2, default=str))
        print(f"  {method} {path} -> {r.status_code}")
        return r

    def wait_task(self, resp: httpx.Response, label: str) -> dict:
        body = resp.json()
        task = body.get("task") or body
        tid = task.get("id")
        for _ in range(60):
            if task.get("status") in ("done", "complete", "completed", "success", "failed", "error"):
                return task
            time.sleep(2)
            task = self.call(f"{label}_task", "GET", f"/api/v1/tasks/{tid}.json").json()
            task = task.get("task") or task
        raise SystemExit(f"task {tid} did not finish")


def _task_route_id(task: dict):
    for item in task.get("items") or []:
        if isinstance(item, dict):
            rid = item.get("item_id") or item.get("id")
            if rid:
                return rid
    return task.get("item_id")


def _route(api: Api, rid, label) -> dict:
    r = api.call(label, "GET", f"/api/v1/routes/{rid}.json")
    r.raise_for_status()
    body = r.json()
    return body.get("route") or body


def _summary(route: dict) -> dict:
    tp = route.get("track_points") or []
    return {
        "updated_at": route.get("updated_at"),
        "distance": route.get("distance"),
        "track_points": len(tp),
        "has_e": any("e" in p for p in tp[:50]),
        "has_S": any("S" in p for p in tp[:50]),
        "has_R": any("R" in p for p in tp[:50]),
        "course_points": len(route.get("course_points") or []),
        "pois": len(route.get("points_of_interest") or []),
    }


def _create(api: Api):
    print("Create throwaway route from a GPX upload")
    r = api.call("create", "POST", "/api/v1/routes", files={
        "file": ("spike.gpx", _gpx(_line(ORIGINAL), SPIKE_NAME, POIS), "application/gpx+xml")},
        data={"name": f"{SPIKE_NAME} - delete me", "attach_waypoints": "true"})
    if r.status_code not in (200, 201, 202):
        sys.exit("create failed; see spikes/out")
    task = api.wait_task(r, "create")
    rid = _task_route_id(task)
    if not rid:
        sys.exit(f"no route id in the finished task (status {task.get('status')}, errors {task.get('errors')}); "
                 "see spikes/out, and check your RwGPS routes for a leftover")
    return rid


def _cue_tuple(c: dict):
    return (c.get("i"), c.get("t"), c.get("_e"), c.get("n"), c.get("description"))


def _poi_tuple(p: dict):
    # An empty `distances` means the POI is no longer attached to the cue sheet.
    return (p.get("id"), p.get("type"), p.get("name"), p.get("distances"))


def _probe_cues(api: Api, rid, route: dict, findings: dict) -> dict:
    """Q2: send our own cues and see what comes back."""
    print("Q2: cue round trip")
    tp = route["track_points"]

    def cue(frac, t, n, **extra):
        i = round(frac * (len(tp) - 1))  # RwGPS may thin the track, so no fixed indices
        return {"i": i, "x": tp[i]["x"], "y": tp[i]["y"], "d": tp[i].get("d", 0), "t": t, "n": n, **extra}

    want = [
        cue(0.1, "Generic", "spike generic", _e=1),
        cue(0.3, "Slight Left", "spike slight left"),
        cue(0.5, "Sharp Right", "spike sharp right"),
        cue(0.7, "Control", "spike controle"),
        cue(0.9, "Left", "spike left", description="kept?"),
    ]

    def put(cues, label):
        return api.call(label, "PUT", f"/api/v1/routes/{rid}.json", json={"route": {"course_points": cues}})

    r = put(want, "cues_put")
    result = findings["cues"] = {"put_status": r.status_code, "sent": [_cue_tuple(c) for c in want]}
    if r.status_code >= 400:
        # One bad type can reject the batch: try each alone, then send the good ones.
        print("  batch rejected; trying each cue type alone")
        result["status_by_type"] = {}
        good = []
        for c in want:
            code = put([c], "cue_" + c["t"].lower().replace(" ", "_")).status_code
            result["status_by_type"][c["t"]] = code
            if code < 400:
                good.append(c)
        if good:
            put(good, "cues_put_accepted")
    after = _route(api, rid, "after_cues")
    result["got"] = [_cue_tuple(c) for c in after.get("course_points") or []]
    print("  sent", result["sent"])
    print("  got ", result["got"])
    return after


def _probe_track(api: Api, rid, before: dict, findings: dict) -> None:
    """Q1: replace the track and see what happens to everything else."""
    print("Q1: replace the track with a detour GPX")
    r = api.call("track_put", "PUT", f"/api/v1/routes/{rid}", files={
        "file": ("detour.gpx", _gpx(_line(DETOUR), f"{SPIKE_NAME} detour"), "application/gpx+xml")})
    result = findings["track_replace"] = {"status": r.status_code}
    if r.status_code == 202:
        task = api.wait_task(r, "track_put")
        result.update(task_status=task.get("status"), task_errors=task.get("errors"),
                      task_item_id=_task_route_id(task))
    after = _route(api, rid, "after_track")
    result["before"], result["after"] = _summary(before), _summary(after)
    result["track_changed"] = (
        [(p["x"], p["y"]) for p in before.get("track_points") or []]
        != [(p["x"], p["y"]) for p in after.get("track_points") or []])
    result["pois_before"] = [_poi_tuple(p) for p in before.get("points_of_interest") or []]
    result["pois_after"] = [_poi_tuple(p) for p in after.get("points_of_interest") or []]
    result["cues_after"] = [_cue_tuple(c) for c in after.get("course_points") or []]
    for k, v in result.items():
        print(f"  {k}: {v}")


def _probe_club(api: Api, club_id, findings: dict) -> None:
    print("Q3: club route edit permission (writes its own name back unchanged)")
    club = _route(api, club_id, "club_get")
    r = api.call("club_put", "PUT", f"/api/v1/routes/{club_id}.json", json={"route": {"name": club.get("name")}})
    findings["club_edit"] = {"status": r.status_code, "owner_user_id": club.get("user_id")}
    print("  ", findings["club_edit"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--route", help="reuse a throwaway route left by an earlier run")
    ap.add_argument("--club-route", help="club-owned route id to test edit permission on (Q3)")
    ap.add_argument("--keep", action="store_true", help="do not delete the throwaway route")
    args = ap.parse_args()
    key, token = os.environ.get("RWGPS_API_KEY"), os.environ.get("RWGPS_AUTH_TOKEN")
    if not key or not token:
        sys.exit("Set RWGPS_API_KEY and RWGPS_AUTH_TOKEN first.")
    OUT.mkdir(exist_ok=True)
    api = Api(key, token)
    findings: dict = {}

    if args.route:
        rid = args.route
        route = _route(api, rid, "reused")
        if not str(route.get("name") or "").startswith(SPIKE_NAME):
            sys.exit(f"route {rid} is named {route.get('name')!r}, not a spike route; refusing to touch it")
    else:
        rid, route = _create(api), None

    try:
        route = route or _route(api, rid, "created")
        findings["route_id"] = rid
        findings["created"] = _summary(route)
        print("  route", rid, findings["created"])
        # Uploads take the account's default visibility, which can be public.
        findings["set_private_status"] = api.call(
            "set_private", "PUT", f"/api/v1/routes/{rid}.json", json={"route": {"visibility": "private"}}).status_code
        after_cues = _probe_cues(api, rid, route, findings)
        _probe_track(api, rid, after_cues, findings)
        if args.club_route:
            _probe_club(api, args.club_route, findings)
    finally:
        # Runs even if a probe fails, so findings are kept and no route is left behind.
        try:
            if not args.keep:
                print("Clean up")
                r = api.call("delete", "DELETE", f"/api/v1/routes/{rid}.json")
                findings["delete_status"] = r.status_code
                if r.status_code >= 300:
                    print(f"  delete failed; remove route {rid} by hand on ridewithgps.com")
        finally:
            (OUT / "findings.json").write_text(json.dumps(findings, indent=2, default=str))
            print(f"\nFindings written to {OUT / 'findings.json'}")


if __name__ == "__main__":
    main()
