"""The routekeeper web server: compare a RideWithGPS route with a ride (see API.md).

Nothing is stored.  Uploaded files live only for the length of one request.
Run locally with:  uvicorn routekeeper.web.app:create_app --factory --port 8000
"""
from __future__ import annotations

import ipaddress
import logging
import secrets
import time
import urllib.parse
from collections import OrderedDict
from datetime import date, datetime
from threading import Lock
from typing import Optional

import anyio
import anyio.to_process
import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import MutableHeaders, UploadFile
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from ..compare import id_from
from ..geo.core import InputError
from ..rwgps import BASE, RwgpsClient, RwgpsError
from .config import Settings
from .limits import BodyLimit, RateLimiter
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
    app.add_middleware(BodyLimit, limit=s.max_total_bytes + 100_000)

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

    def read_route(route_id: str, session: Optional[dict], request: Request) -> dict:
        try:
            return _read_route(route_id, session)
        except RwgpsError as e:
            if e.status != 401 or not session:
                raise
        # The sign-in has lapsed.  A public route is still readable without it.
        request.state.expired = True
        return _read_route(route_id, None)

    def _read_route(route_id: str, session: Optional[dict]) -> dict:
        public = not session and not s.personal
        found = cache.get(route_id) if public else None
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
    async def login(request: Request):
        limit(reads, request)
        if not s.can_connect:
            raise HTTPException(503, "Connecting RideWithGPS is not set up on this server.")
        state = secrets.token_urlsafe(24)
        query = urllib.parse.urlencode({
            "client_id": s.client_id, "redirect_uri": f"{s.public_url}/api/rwgps/callback",
            "response_type": "code", "state": state})
        response = RedirectResponse(f"{BASE}/oauth/authorize?{query}", 303)
        sessions.start(response, state)
        return response

    @app.get("/api/rwgps/callback")
    async def callback(request: Request, code: str = "", state: str = ""):
        limit(reads, request)
        ok = RedirectResponse(f"{s.public_url}/", 303)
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
    async def rides(request: Request, page: int = 1):
        limit(reads, request)
        session = sessions.read(request)
        if not session and not s.personal:
            raise HTTPException(401, "Connect RideWithGPS to see your rides.")
        page = min(max(page, 1), 500)

        def read():
            with client(session) as c:
                return c.trips(page)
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

    @app.post("/api/compare")
    async def compare_route(request: Request):
        nonlocal waiting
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
                raise HTTPException(413, f"Each file can be up to {s.max_file_bytes // 1_000_000} MB.")
            files = [((f.filename or "").replace("\\", "/").rsplit("/", 1)[-1][:120], await f.read()) for f in uploads]

        if waiting >= s.compare_waiting:
            raise HTTPException(503, "Too many comparisons are running. Try again in a minute.", {"Retry-After": "60"})
        waiting += 1
        try:
            await busy.acquire()
        finally:
            waiting -= 1
        try:
            if await request.is_disconnected():
                return Response(status_code=499)
            found = await anyio.to_thread.run_sync(lambda: read_route(rid, session, request))
            trip = await anyio.to_thread.run_sync(lambda: read_trip(trip_id, session)) if trip_id else None
            done = await until_gone(request, crunch, found, rid, files, trip, _trip_date(trip or {}), s.max_points)
            return JSONResponse(done) if done is not None else Response(status_code=499)
        except RwgpsError as e:
            raise refused(e, session, request)
        except InputError as e:
            raise HTTPException(422, _sentence(str(e)))
        except TimeoutError:
            raise HTTPException(422, "That ride took too long to compare.")
        finally:
            busy.release()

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

    @app.api_route("/api/{path:path}", methods=["GET", "POST"])
    async def nothing(path: str):
        raise HTTPException(404, "There is nothing at that address.")

    @app.get("/healthz")
    async def health():
        return {"ok": True}

    if s.static_dir:
        app.mount("/", StaticFiles(directory=s.static_dir, html=True), name="page")
    return app
