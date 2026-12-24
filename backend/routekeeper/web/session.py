"""Sign-in state, held only in the visitor's own cookies.

The RideWithGPS token is encrypted into an HttpOnly cookie, so page scripts
cannot read it and the server has nothing to store.
"""
from __future__ import annotations

import base64
import hashlib
import json
import secrets
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken
from starlette.requests import Request
from starlette.responses import Response

from .config import Settings

SESSION, STATE = "rk_session", "rk_signin"
SESSION_AGE = 30 * 24 * 3600
STATE_AGE = 600


class Sessions:
    def __init__(self, settings: Settings):
        self._s = settings
        key = hashlib.sha256(b"routekeeper session" + settings.session_secret.encode()).digest()
        self._box = Fernet(base64.urlsafe_b64encode(key)) if settings.session_secret else None

    def _set(self, response: Response, name: str, value: str, age: int) -> None:
        response.set_cookie(name, value, max_age=age, httponly=True, secure=self._s.secure_cookies,
                            samesite="lax", path="/api")

    def _clear(self, response: Response, name: str) -> None:
        response.delete_cookie(name, httponly=True, secure=self._s.secure_cookies, samesite="lax", path="/api")

    def read(self, request: Request) -> Optional[dict]:
        """{"token", "name"} or None."""
        raw = request.cookies.get(SESSION)
        if not raw or not self._box:
            return None
        try:
            data = json.loads(self._box.decrypt(raw.encode(), ttl=SESSION_AGE))
        except (InvalidToken, ValueError):
            return None
        return data if isinstance(data, dict) and data.get("token") else None

    def write(self, response: Response, token: str, name: Optional[str]) -> None:
        assert self._box
        self._set(response, SESSION, self._box.encrypt(json.dumps({"token": token, "name": name}).encode()).decode(), SESSION_AGE)

    def clear(self, response: Response) -> None:
        self._clear(response, SESSION)

    def start(self, response: Response, state: str) -> None:
        self._set(response, STATE, state, STATE_AGE)

    def finish(self, request: Request, response: Response, state: str) -> bool:
        """True if this sign-in was started by this browser."""
        expected = request.cookies.get(STATE) or ""
        self._clear(response, STATE)
        return bool(expected) and secrets.compare_digest(expected.encode(), state.encode())
