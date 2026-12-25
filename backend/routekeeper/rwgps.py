"""RideWithGPS client: read routes and rides (trips), and create a new route.

It has no way to delete anything.  What may be changed is up to the caller: web/copy.py
changes the route it has just created, and web/edits.py the cues of a copy made here.
"""
from __future__ import annotations

import time
from datetime import datetime, timezone
from typing import Callable, Optional

import httpx

from .geo.core import Fix

BASE = "https://ridewithgps.com"


class RwgpsError(RuntimeError):
    def __init__(self, message: str, status: int = 0):
        super().__init__(message)
        self.status = status


_MESSAGES = {
    401: "RideWithGPS rejected the credentials",
    403: "this account is not allowed to see that {what}",
    404: "no such {what} on RideWithGPS (or it is private)",
}


_WRITE_MESSAGES = {
    401: "RideWithGPS rejected the credentials",
    403: "RideWithGPS does not let this account create that route",
    413: "the copy is too large for RideWithGPS",
}


class RwgpsClient:
    """Three ways to read: a personal key and token, a visitor's sign-in (`bearer`), or
    neither.  With neither, only public routes can be read, through the same address
    a browser would use."""

    def __init__(self, api_key: str = "", auth_token: str = "", transport: Optional[httpx.BaseTransport] = None,
                 bearer: str = "", timeout: float = 60):
        headers = {"Accept": "application/json", "User-Agent": "routekeeper"}
        if bearer:
            headers["Authorization"] = f"Bearer {bearer}"
        elif auth_token:
            headers.update({"x-rwgps-api-key": api_key, "x-rwgps-auth-token": auth_token})
        self._signed_in = bool(bearer or auth_token)
        self._http = httpx.Client(base_url=BASE, timeout=timeout, transport=transport, headers=headers)

    def __enter__(self) -> "RwgpsClient":
        return self

    def __exit__(self, *_) -> None:
        self._http.close()

    def _json(self, path: str, what: str, **params) -> dict:
        try:
            r = self._http.get(path, params=params)
        except httpx.HTTPError as e:
            raise RwgpsError("RideWithGPS did not answer", 502) from e
        if r.status_code != 200:
            text = _MESSAGES.get(r.status_code, "RideWithGPS returned {code} for that {what}")
            raise RwgpsError(text.format(what=what, code=r.status_code), r.status_code)
        try:
            body = r.json()
        except ValueError as e:
            raise RwgpsError("RideWithGPS sent something unexpected", 502) from e
        if not isinstance(body, dict):
            raise RwgpsError("RideWithGPS sent something unexpected", 502)
        return body

    def _get(self, kind: str, id_: str) -> dict:
        path = f"/api/v1/{kind}s/{id_}.json" if self._signed_in else f"/{kind}s/{id_}.json"
        body = self._json(path, "ride" if kind == "trip" else kind)
        return body.get(kind) or body

    def me(self) -> dict:
        body = self._json("/api/v1/users/current.json", "account")
        return body.get("user") or body

    def trips(self, page: int = 1, page_size: int = 20, name: str = "") -> tuple[list[dict], bool]:
        """One page of the user's rides, and whether there are more.  `name` matches part of a name."""
        only = {"name": name} if name else {}
        body = self._json("/api/v1/trips.json", "ride list", page=page, page_size=page_size, **only)
        more = ((body.get("meta") or {}).get("pagination") or {}).get("next_page_url")
        return body.get("trips") or [], bool(more)

    def route(self, route_id: str) -> dict:
        return self._get("route", route_id)

    def trip(self, trip_id: str) -> dict:
        return self._get("trip", trip_id)


    # ── Creating a route ──

    def _send(self, method: str, path: str, **kw) -> dict:
        try:
            r = self._http.request(method, path, **kw)
        except httpx.HTTPError as e:
            raise RwgpsError("RideWithGPS did not answer", 502) from e
        if r.status_code >= 300:
            text = _WRITE_MESSAGES.get(r.status_code, "RideWithGPS refused the request (error {code})")
            raise RwgpsError(text.format(code=r.status_code), r.status_code)
        try:
            body = r.json()
        except ValueError as e:
            raise RwgpsError("RideWithGPS sent something unexpected", 502) from e
        return body if isinstance(body, dict) else {}

    def create_route(self, gpx: bytes, name: str, description: str, wait_s: float = 90,
                     sleep: Callable[[float], None] = time.sleep) -> str:
        """Upload a new route and return its id.  It has the account's default visibility."""
        unsure = ("RideWithGPS stopped answering, so the copy may have been made. Look for it in your routes before you "
                  "try again, and check who can see it. If it is there it has no cues, so delete it")
        try:
            body = self._send("POST", "/api/v1/routes", files={"file": ("route.gpx", gpx, "application/gpx+xml")},
                              data={"name": name, "description": description, "attach_waypoints": "true"})
        except RwgpsError as e:
            raise RwgpsError(unsure, 504) if e.status >= 500 else e
        task = body.get("task") or body
        path = f"/api/v1/tasks/{task.get('id')}.json"
        waited, failures = 0.0, 0
        while task.get("status") == "pending":
            if waited >= wait_s:
                raise RwgpsError("RideWithGPS is still working on the copy. Look for it in your routes in a few minutes, "
                                 "and check who can see it. It will have no cues, so delete it before you make another", 504)
            step = 1.0 if waited < 20 else 3.0
            sleep(step)
            waited += step
            try:
                body = self._json(path, "upload")
            except RwgpsError as e:
                failures += 1  # the upload goes on even if one check fails
                if failures > 5:
                    raise RwgpsError(unsure, 504) from e
                continue
            task = body.get("task") or body
        for item in task.get("items") or []:
            if item.get("item_type", "route") == "route" and item.get("item_id"):
                return str(item["item_id"])
        codes = {str(e.get("code")) for e in task.get("errors") or [] if isinstance(e, dict)}
        if "duplicate" in codes:
            raise RwgpsError("RideWithGPS says this exact route is already in your account", 409)
        raise RwgpsError("RideWithGPS could not turn the copy into a route", 502)

    def update_route(self, route_id: str, **fields) -> dict:
        body = self._send("PUT", f"/api/v1/routes/{route_id}.json", json={"route": fields})
        return body.get("route") or body


def trip_fixes(trip: dict) -> list[list[Fix]]:
    """A RwGPS trip in the same shape as a parsed GPX/FIT file."""
    fixes = [
        Fix(float(p["y"]), float(p["x"]),
            datetime.fromtimestamp(p["t"], timezone.utc) if p.get("t") is not None else None,
            p.get("e"))
        for p in trip.get("track_points") or []
        if p.get("x") is not None and p.get("y") is not None
    ]
    return [fixes] if fixes else []
