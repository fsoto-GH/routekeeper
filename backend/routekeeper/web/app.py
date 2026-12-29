"""The routekeeper web server: compare a RideWithGPS route with a ride (see API.md).

Nothing is stored.  Uploaded files live only for the length of one request.
Run locally with:  uvicorn routekeeper.web.app:create_app --factory --port 8000
"""
from __future__ import annotations

import hashlib
import ipaddress
import logging
import secrets
import time
import urllib.parse
from collections import OrderedDict
from contextlib import asynccontextmanager
from datetime import date, datetime
from threading import Lock
from typing import Annotated, Literal, Optional

import anyio
import anyio.to_process
import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError
from starlette.datastructures import MutableHeaders, UploadFile
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from ..compare import id_from
from ..geo.core import InputError, TooManyPoints
from ..rwgps import BASE, RwgpsClient, RwgpsError
from .changes import changes, original_of
from .config import Settings
from .copy import Change, ControlIcon, Crossing, RouteChanged, draft_copy, send_copy
from .edits import Edit, NewCue, save_cues
from .limits import BodyLimit, Once, RateLimiter
from .present import route_summary
from .session import Sessions
from .work import checked_route, crunch

log = logging.getLogger("routekeeper")

TILES = "https://tiles.openfreemap.org"
CSP = "; ".join([
    "default-src 'self'", "script-src 'self'", "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' https://fonts.gstatic.com",
    f"img-src 'self' data: blob: {TILES}", f"connect-src 'self' {TILES}",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
])
EXPIRED = "Your RideWithGPS connection has expired. Connect it again."


def _one_line(text: str) -> str:
    return " ".join("".join(c if c.isprintable() else " " for c in text).split())


class NameIn(BaseModel):
    from_m: float = Field(ge=-1e4, le=1e8, allow_inf_nan=False)
    to_m: float = Field(ge=-1e4, le=1e8, allow_inf_nan=False)
    name: str = Field(max_length=128)

    def cleaned(self) -> tuple[float, float, str]:
        """On one line, because it becomes part of a cue."""
        return self.from_m, self.to_m, _one_line(self.name)


class ChangeIn(BaseModel):
    from_m: float = Field(ge=0, le=1e8, allow_inf_nan=False)
    to_m: float = Field(ge=0, le=1e8, allow_inf_nan=False)
    ride_line: list[tuple[Annotated[float, Field(ge=-85, le=85)], Annotated[float, Field(ge=-180, le=180)]]] = Field(
        min_length=2, max_length=100_000)
    on_roads: bool = False
    names: list[NameIn] = Field(default=[], max_length=5000)


class CrossingIn(BaseModel):
    at_m: float = Field(ge=0, le=1e8, allow_inf_nan=False)
    lat: float = Field(ge=-85, le=85)
    lon: float = Field(ge=-180, le=180)
    text: str = Field(max_length=128)
    cue: bool
    icon: bool

    def cleaned(self) -> Crossing:
        return Crossing(self.at_m, self.lat, self.lon, _one_line(self.text) or "Railroad tracks", self.cue, self.icon)


class ControlIconIn(BaseModel):
    lat: float = Field(ge=-85, le=85)
    lon: float = Field(ge=-180, le=180)
    text: str = Field(max_length=128)

    def cleaned(self) -> ControlIcon:
        return ControlIcon(self.lat, self.lon, _one_line(self.text) or "Control")


class CopyIn(BaseModel):
    route: str = Field(max_length=200)
    length_m: float = Field(allow_inf_nan=False)
    name: str = Field(max_length=128)
    private: bool = False
    attempt: str = Field(pattern=r"^[0-9a-f]{32}$")
    changes: list[ChangeIn] = Field(min_length=1, max_length=500)
    crossings: list[CrossingIn] = Field(default=[], max_length=500)
    control_icons: list[ControlIconIn] = Field(default=[], max_length=500)


class RemoveIn(BaseModel):
    action: Literal["remove"]
    id: str = Field(max_length=40)


class EditIn(BaseModel):
    action: Literal["edit"]
    id: str = Field(max_length=40)
    text: str = Field(max_length=500)
    type: str = Field(max_length=40)


class AddIn(BaseModel):
    action: Literal["add"]
    at_m: float = Field(ge=0, le=1e8, allow_inf_nan=False)
    lat: float = Field(ge=-85, le=85)
    lon: float = Field(ge=-180, le=180)
    text: str = Field(max_length=500)
    type: str = Field(max_length=40)


class CuesIn(BaseModel):
    copy_id: str = Field(alias="copy", pattern=r"^[0-9]{1,12}$")
    original: str = Field(default="", max_length=200)
    attempt: str = Field(pattern=r"^[0-9a-f]{32}$")
    cues: list[Annotated[RemoveIn | EditIn | AddIn, Field(discriminator="action")]] = Field(min_length=1, max_length=1000)


class RouteCache:
    """Public routes for a few minutes, so a preview and its comparison read RideWithGPS once."""

    def __init__(self, seconds: float = 300, size: int = 16):
        self._seconds, self._size, self._lock = seconds, size, Lock()
        self._items: OrderedDict[str, tuple[float, dict]] = OrderedDict()

    def get(self, key: str) -> Optional[dict]:
        with self._lock:
            at, value = self._items.get(key, (0.0, None))
            return value if value is not None and time.monotonic() - at < self._seconds else None

    def put(self, key: str, value: dict) -> None:
        with self._lock:
            self._items[key] = (time.monotonic(), value)
            self._items.move_to_end(key)
            while len(self._items) > self._size:
                self._items.popitem(last=False)


class Headers:
    """Security and caching headers on every answer.

    Plain ASGI on purpose: Starlette's function middleware hides from the routes
    that a visitor has left, and long comparisons need to know.
    """

    def __init__(self, app, settings: Settings, sessions: Sessions):
        self.app, self._s, self._sessions = app, settings, sessions

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        request = Request(scope)

        async def with_headers(message):
            if message["type"] == "http.response.start":
                self._add(request, MutableHeaders(scope=message))
            await send(message)

        if self._s.personal and not _loopback(request):
            return await JSONResponse({"detail": "This copy only answers on the computer it runs on."}, 403)(
                scope, receive, with_headers)
        await self.app(scope, receive, with_headers)

    def _add(self, request: Request, h: MutableHeaders) -> None:
        h.setdefault("Content-Security-Policy", CSP)
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if self._s.secure_cookies:
            h.setdefault("Strict-Transport-Security", "max-age=31536000")
        path = request.url.path
        if path.startswith("/api/"):
            h["Cache-Control"] = "no-store"
        elif not path.startswith("/assets/"):
            h["Cache-Control"] = "no-cache"  # so a new version is picked up at once
        if getattr(request.state, "expired", False):
            gone = Response()
            self._sessions.clear(gone)
            h.append("set-cookie", gone.headers["set-cookie"])


def _sentence(text: str) -> str:
    text = text.strip()
    return text[:1].upper() + text[1:] + ("" if text.endswith((".", "!", "?")) else ".")


def _loopback(request: Request) -> bool:
    try:
        return bool(request.client) and ipaddress.ip_address(request.client.host).is_loopback
    except ValueError:
        return False


def _too_many(wait: int) -> HTTPException:
    return HTTPException(429, "Too many requests. Wait a little and try again.", {"Retry-After": str(wait)})


def _trip_date(trip: dict) -> Optional[date]:
    try:
        return datetime.fromisoformat(str(trip.get("departed_at") or "")[:10]).date()
    except ValueError:
        return None


def create_app(settings: Optional[Settings] = None, transport: Optional[httpx.BaseTransport] = None) -> FastAPI:
    """`transport` replaces the connection to RideWithGPS in tests."""
    s = settings or Settings.from_env()
    sessions = Sessions(s)
    reads = RateLimiter(60, 60)
    compares = RateLimiter(10, 600)
    copies = RateLimiter(10, 3600)
    saves = RateLimiter(60, 3600)
    attempts = Once()
    busy = anyio.Semaphore(s.compare_at_once)
    processes = anyio.CapacityLimiter(s.compare_at_once)
    waiting = 0
    cache = RouteCache()

    app = FastAPI(title="routekeeper", docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(GZipMiddleware, minimum_size=1000)

    app.add_middleware(Headers, settings=s, sessions=sessions)
    if s.personal:
        # Otherwise another website could point its own name at this computer and read the owner's rides.
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
    app.add_middleware(BodyLimit, limits={"/api/compare": s.max_total_bytes + 100_000, "/api/copy": 4_000_000, "/api/cues": 500_000})

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, e: StarletteHTTPException):
        return JSONResponse({"detail": e.detail}, e.status_code, e.headers)

    @app.exception_handler(RequestValidationError)
    async def bad_request(_: Request, e: RequestValidationError):
        return JSONResponse({"detail": "That request is not valid."}, 400)

    @app.exception_handler(Exception)
    async def unexpected(_: Request, e: Exception):
        return JSONResponse({"detail": "Something went wrong here. Try again."}, 500, {"Cache-Control": "no-store"})

    def visitor(request: Request) -> str:
        raw = (request.headers.get(s.client_ip_header) if s.client_ip_header else None) or (
            request.client.host if request.client else "")
        try:
            ip = ipaddress.ip_address(raw.strip())
        except ValueError:
            return "unknown"
        # One IPv6 customer has a whole /64.
        return str(ipaddress.ip_network((ip, 64), strict=False)) if ip.version == 6 else str(ip)

    def limit(limiter: RateLimiter, request: Request) -> None:
        wait = limiter.hit(visitor(request))
        if wait:
            raise _too_many(wait)

    def client(session: Optional[dict]) -> RwgpsClient:
        if s.personal:
            return RwgpsClient(s.api_key, s.auth_token, transport=transport, timeout=30)
        return RwgpsClient(bearer=(session or {}).get("token", ""), transport=transport, timeout=30)

    def refused(e: RwgpsError, session: Optional[dict], request: Request) -> HTTPException:
        if session and (e.status == 401 or getattr(request.state, "expired", False)):
            request.state.expired = True
            return HTTPException(401, EXPIRED)
        text = _sentence(str(e))
        if e.status in (401, 403, 404):
            if not session and not s.personal and s.can_connect:
                text += " If it is yours, connect RideWithGPS first."
            return HTTPException(404 if e.status == 401 else e.status, text)
        return HTTPException(502, text)

    def read_route(route_id: str, session: Optional[dict], request: Request, fresh: bool = False) -> dict:
        try:
            return _read_route(route_id, session, fresh)
        except RwgpsError as e:
            if e.status != 401 or not session:
                raise
        # The sign-in has lapsed.  A public route is still readable without it.
        request.state.expired = True
        return _read_route(route_id, None, fresh)

    def _read_route(route_id: str, session: Optional[dict], fresh: bool) -> dict:
        public = not session and not s.personal
        found = cache.get(route_id) if public and not fresh else None
        if found is None:
            with client(session) as c:
                found = checked_route(c.route(route_id))
            if public:
                cache.put(route_id, found)
        return found

    # ── Sign-in ──

    @app.get("/api/session")
    async def session_state(request: Request):
        session = sessions.read(request)
        return {"can_connect": s.can_connect, "connected": bool(session) or s.personal,
                "name": (session or {}).get("name")}

    @app.get("/api/rwgps/login")
    async def login(request: Request, tab: str = ""):
        limit(reads, request)
        if not s.can_connect:
            raise HTTPException(503, "Connecting RideWithGPS is not set up on this server.")
        state = ("tab-" if tab else "") + secrets.token_urlsafe(24)
        query = urllib.parse.urlencode({
            "client_id": s.client_id, "redirect_uri": f"{s.public_url}/api/rwgps/callback",
            "response_type": "code", "state": state})
        response = RedirectResponse(f"{BASE}/oauth/authorize?{query}", 303)
        sessions.start(response, state)
        return response

    @app.get("/api/rwgps/callback")
    async def callback(request: Request, code: str = "", state: str = ""):
        limit(reads, request)
        ok = RedirectResponse(f"{s.public_url}/{'?signin=done' if state.startswith('tab-') else ''}", 303)
        failed = RedirectResponse(f"{s.public_url}/?signin=failed", 303)
        sessions.finish(request, failed, state)
        if not s.can_connect or not sessions.finish(request, ok, state) or not code:
            return failed
        try:
            token, name = await anyio.to_thread.run_sync(lambda: _exchange(code))
        except (RwgpsError, httpx.HTTPError, ValueError) as e:
            log.warning("RideWithGPS sign-in failed: %s", type(e).__name__)
            return failed
        sessions.write(ok, token, name)
        return ok

    def _exchange(code: str) -> tuple[str, Optional[str]]:
        with httpx.Client(base_url=BASE, transport=transport, timeout=15) as http:
            r = http.post("/oauth/token.json", json={
                "grant_type": "authorization_code", "code": code, "client_id": s.client_id,
                "client_secret": s.client_secret, "redirect_uri": f"{s.public_url}/api/rwgps/callback"})
        body = r.json() if r.status_code == 200 else None
        token = body.get("access_token") if isinstance(body, dict) else None
        if not isinstance(token, str) or not token:
            raise ValueError("no token")
        with RwgpsClient(bearer=token, transport=transport, timeout=15) as c:
            return token, c.me().get("name")

    @app.post("/api/rwgps/logout")
    async def logout(request: Request):
        session = sessions.read(request)
        response = Response(status_code=204)
        if session:
            sessions.clear(response)
            def revoke():
                with httpx.Client(base_url=BASE, transport=transport, timeout=10) as http:
                    http.post("/oauth/revoke.json", json={
                        "client_id": s.client_id, "client_secret": s.client_secret, "token": session["token"]})
            try:
                await anyio.to_thread.run_sync(revoke)
            except httpx.HTTPError:
                log.warning("could not revoke a RideWithGPS token")
        return response

    # ── Reading RideWithGPS ──

    @app.get("/api/routes/{route_id}")
    async def route(request: Request, route_id: str):
        limit(reads, request)
        session = sessions.read(request)
        try:
            rid = id_from(route_id, "route")
            return await anyio.to_thread.run_sync(lambda: route_summary(read_route(rid, session, request), rid))
        except RwgpsError as e:
            raise refused(e, session, request)
        except InputError as e:
            raise HTTPException(400, _sentence(str(e)))

    @app.get("/api/rides")
    async def rides(request: Request, page: int = 1, name: str = ""):
        limit(reads, request)
        session = sessions.read(request)
        if not session and not s.personal:
            raise HTTPException(401, "Connect RideWithGPS to see your rides.")
        page = min(max(page, 1), 500)

        def read():
            with client(session) as c:
                return c.trips(page, name=name.strip()[:100])
        try:
            found, more = await anyio.to_thread.run_sync(read)
        except RwgpsError as e:
            raise refused(e, session, request)
        return {
            "rides": [{"id": str(t["id"]), "name": t.get("name") or "Untitled ride",
                       "date": d.isoformat() if (d := _trip_date(t)) else None,
                       "length_m": float(t.get("distance") or 0)} for t in found if t.get("id")],
            "next_page": page + 1 if more else None,
        }

    # ── Comparing ──

    @asynccontextmanager
    async def turn(request: Request):
        """Heavy work takes turns.  Too many waiting is refused at once, and who leaves gives up the place."""
        nonlocal waiting
        if waiting >= s.compare_waiting:
            raise HTTPException(503, "Too many comparisons are running. Try again in a minute.", {"Retry-After": "60"})
        waiting += 1
        try:
            got = False
            while not got:
                with anyio.move_on_after(1):
                    await busy.acquire()
                    got = True
                if not got and await request.is_disconnected():
                    raise HTTPException(499, "The visitor has left.")
        finally:
            waiting -= 1
        try:
            yield
        finally:
            busy.release()

    @app.post("/api/compare")
    async def compare_route(request: Request):
        limit(compares, request)  # before the upload is read
        session = sessions.read(request)
        async with request.form(max_files=s.max_files, max_fields=10) as form:
            try:
                rid = id_from(str(form.get("route") or ""), "route")
                trip_id = id_from(str(form["trip"]), "trip") if form.get("trip") else None
            except InputError as e:
                raise HTTPException(400, _sentence(str(e)))
            uploads = [f for f in form.getlist("files") if isinstance(f, UploadFile) and f.size]
            if bool(trip_id) == bool(uploads):
                raise HTTPException(400, "Choose one ride: from RideWithGPS or from files.")
            if trip_id and not session and not s.personal:
                raise HTTPException(401, "Connect RideWithGPS to use one of your rides.")
            if any((f.size or 0) > s.max_file_bytes for f in uploads):
                raise HTTPException(413, f"Each file can be up to {s.max_file_bytes // 1_000_000} MB. A FIT file is much smaller than a GPX file.")
            files = [((f.filename or "").replace("\\", "/").rsplit("/", 1)[-1][:120], await f.read()) for f in uploads]

        async with turn(request):
            try:
                if await request.is_disconnected():
                    return Response(status_code=499)
                found = await anyio.to_thread.run_sync(lambda: read_route(rid, session, request))
                trip = await anyio.to_thread.run_sync(lambda: read_trip(trip_id, session)) if trip_id else None
                done = await until_gone(request, crunch, found, rid, files, trip, _trip_date(trip or {}), s.max_points)
                return JSONResponse(done) if done is not None else Response(status_code=499)
            except RwgpsError as e:
                raise refused(e, session, request)
            except TooManyPoints as e:
                log.warning("Ride refused: %s", e.found)
                raise HTTPException(422, _sentence(str(e)))
            except InputError as e:
                raise HTTPException(422, _sentence(str(e)))
            except TimeoutError:
                raise HTTPException(422, "That ride took too long to compare.")

    def read_trip(trip_id: str, session: Optional[dict]) -> dict:
        with client(session) as c:
            return c.trip(trip_id)

    async def until_gone(request: Request, work, *args):
        """Run `work` in another process.  Stop it, and return None, if the visitor leaves."""
        done, error = None, None

        async def run():
            nonlocal done, error
            try:
                with anyio.fail_after(s.compare_seconds):
                    done = await anyio.to_process.run_sync(work, *args, cancellable=True, limiter=processes)
            except (InputError, TimeoutError) as e:
                error = e
            group.cancel_scope.cancel()

        async with anyio.create_task_group() as group:
            group.start_soon(run)
            while not await request.is_disconnected():
                await anyio.sleep(1)
            group.cancel_scope.cancel()
        if error:
            raise error
        return done

    # ── The edited copy ──

    @app.get("/api/changes/{copy_id}")
    async def copy_changes(request: Request, copy_id: str, original: str = ""):
        limit(reads, request)
        done = await read_changes(request, sessions.read(request), copy_id, original)
        return JSONResponse(done) if done is not None else Response(status_code=499)

    async def read_changes(request: Request, session: Optional[dict], copy_id: str, original: str) -> Optional[dict]:
        """None when the visitor has left."""
        try:
            cid = id_from(copy_id, "route")
            given = id_from(original, "route") if original else None
        except InputError as e:
            raise HTTPException(400, _sentence(str(e)))

        def read() -> tuple[dict, str, dict]:
            copy = read_route(cid, session, request, fresh=True)  # it may have been edited a moment ago
            oid = given or original_of(copy)
            if not oid:
                raise InputError("that route does not say which route it was copied from. Add the link of the original")
            return read_route(oid, session, request), oid, copy
        async with turn(request):
            try:
                before, oid, copy = await anyio.to_thread.run_sync(read)
                return await until_gone(request, changes, before, oid, copy, cid)
            except RwgpsError as e:
                raise refused(e, session, request)
            except InputError as e:
                raise HTTPException(422, _sentence(str(e)))
            except TimeoutError:
                raise HTTPException(422, "Those routes took too long to compare.")

    def json_only(request: Request) -> None:
        # Another website can make a browser post a form here, but not JSON, and these write to an account.
        if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
            raise HTTPException(415, "That request is not valid.")

    def attempt_of(session: Optional[dict], body: bytes) -> tuple[bytes, bytes]:
        # Browsers resend a request by themselves when the connection drops, and that must not do
        # the work a second time.  Only the same request from the same account is a repeat.
        account = (session or {}).get("token", "")
        return hashlib.sha256(account.encode()).digest(), hashlib.sha256(body).digest()

    @app.post("/api/cues")
    async def change_cues(request: Request):
        json_only(request)
        session = sessions.read(request)
        if not session and not s.personal:
            raise HTTPException(401, "Connect RideWithGPS to save to the copy.")
        body = await request.body()
        try:
            wanted = CuesIn.model_validate_json(body)
        except ValidationError:
            raise HTTPException(400, "That request is not valid.")
        edits = [Edit(c.id) if c.action == "remove" else Edit(c.id, _one_line(c.text), c.type)
                 for c in wanted.cues if c.action != "add"]
        new = [NewCue(c.at_m, c.lat, c.lon, _one_line(c.text), c.type) for c in wanted.cues if c.action == "add"]
        if any(e.text == "" for e in (*edits, *new)):
            raise HTTPException(400, "A cue needs a text.")
        attempt = attempt_of(session, body)
        if not attempts.known(attempt):
            limit(saves, request)

        def save() -> None:
            with client(session) as c:
                save_cues(c, wanted.copy_id, edits, new)
        try:
            await attempts.run(attempt, lambda: anyio.to_thread.run_sync(save))
        except RouteChanged as e:
            raise HTTPException(409, str(e))
        except RwgpsError as e:
            raise HTTPException(504, _sentence(str(e))) if e.status == 504 else refused(e, session, request)
        except InputError as e:
            raise HTTPException(422, _sentence(str(e)))
        # It is saved, so from here on nothing may look like a failure to save.
        try:
            now = await read_changes(request, session, wanted.copy_id, wanted.original)
        except HTTPException:
            now = None
        except Exception:
            log.exception("reading a copy again failed")
            now = None
        return JSONResponse({"changes": now})

    @app.post("/api/copy")
    async def copy_route(request: Request):
        json_only(request)
        session = sessions.read(request)
        if not session and not s.personal:
            raise HTTPException(401, "Connect RideWithGPS to save the copy to your account.")
        try:
            body = await request.body()
            wanted = CopyIn.model_validate_json(body)
            rid = id_from(wanted.route, "route")
        except (ValidationError, InputError):
            raise HTTPException(400, "That request is not valid.")
        name = " ".join(wanted.name.split())
        if not name:
            raise HTTPException(400, "Give the copy a name.")
        attempt = attempt_of(session, body)
        if not attempts.known(attempt):
            limit(copies, request)

        def make() -> dict:
            with client(session) as c:
                original = checked_route(c.route(rid))
                wanted_changes = [
                    Change(x.from_m, x.to_m, x.ride_line, x.on_roads, [n for n in (n.cleaned() for n in x.names) if n[2]])
                    for x in wanted.changes]
                draft = draft_copy(original, rid, wanted.length_m, name, wanted_changes, date.today(),
                                   [x.cleaned() for x in wanted.crossings], [x.cleaned() for x in wanted.control_icons])
                return send_copy(c, draft, name, wanted.private)
        try:
            # Runs to the end even if the visitor leaves: a half-made copy would be worse.
            return await attempts.run(attempt, lambda: anyio.to_thread.run_sync(make))
        except RouteChanged as e:
            raise HTTPException(409, str(e))
        except RwgpsError as e:
            if e.status in (409, 504):
                raise HTTPException(422 if e.status == 409 else 504, _sentence(str(e)))
            raise refused(e, session, request)
        except InputError as e:
            raise HTTPException(422, _sentence(str(e)))
        except Exception:
            log.exception("making a copy failed")
            raise HTTPException(500, "Something went wrong here, and the copy may have been made. Look for it in your "
                                     "RideWithGPS routes before you try again, and check who can see it.")

    @app.api_route("/api/{path:path}", methods=["GET", "POST"])
    async def nothing(path: str):
        raise HTTPException(404, "There is nothing at that address.")

    @app.get("/healthz")
    async def health():
        return {"ok": True}

    if s.static_dir:
        app.mount("/", StaticFiles(directory=s.static_dir, html=True), name="page")
    return app
