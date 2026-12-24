"""Read-only RideWithGPS client: routes and the user's recorded rides (trips)."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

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

    def trips(self, page: int = 1, page_size: int = 20) -> tuple[list[dict], bool]:
        """One page of the user's rides, and whether there are more."""
        body = self._json("/api/v1/trips.json", "ride list", page=page, page_size=page_size)
        more = ((body.get("meta") or {}).get("pagination") or {}).get("next_page_url")
        return body.get("trips") or [], bool(more)

    def route(self, route_id: str) -> dict:
        return self._get("route", route_id)

    def trip(self, trip_id: str) -> dict:
        return self._get("trip", trip_id)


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
