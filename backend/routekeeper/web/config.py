"""Settings from environment variables (see .env.example)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Mapping, Optional


def _flag(value: Optional[str]) -> bool:
    return str(value or "").strip().lower() in ("1", "true", "yes", "on")


def _count(value: Optional[str], default: int) -> int:
    """A whole number of at least 1. A typo must not keep the server from starting."""
    text = str(value or "").strip()
    return max(1, int(text)) if text.isdecimal() else default


@dataclass(frozen=True)
class Settings:
    client_id: str = ""
    client_secret: str = field(default="", repr=False)
    session_secret: str = field(default="", repr=False)  # encrypts the sign-in cookie
    public_url: str = "http://localhost:8000"            # where the browser reaches this server
    client_ip_header: str = ""                           # set by the hosting proxy; empty = socket address
    static_dir: Optional[Path] = None

    # Local use only: read with one personal token instead of sign-in.
    local: bool = False
    api_key: str = field(default="", repr=False)
    auth_token: str = field(default="", repr=False)

    max_file_bytes: int = 15_000_000
    max_total_bytes: int = 30_000_000
    max_files: int = 5
    max_points: int = 500_000  # one every second for almost six days
    compare_seconds: float = 120
    compare_at_once: int = 2       # each can need 300 MB for a ride of several days
    compare_waiting: int = 4

    @property
    def secure_cookies(self) -> bool:
        return self.public_url.startswith("https://")

    @property
    def can_connect(self) -> bool:
        return bool(self.client_id and self.client_secret and self.session_secret)

    @property
    def personal(self) -> bool:
        return bool(self.local and self.api_key and self.auth_token)

    @classmethod
    def from_env(cls, env: Mapping[str, str] = os.environ) -> "Settings":
        static = Path(env.get("STATIC_DIR") or Path(__file__).resolve().parents[3] / "frontend" / "dist")
        s = cls(
            client_id=env.get("RWGPS_CLIENT_ID", ""), client_secret=env.get("RWGPS_CLIENT_SECRET", ""),
            session_secret=env.get("SESSION_SECRET", ""),
            public_url=env.get("PUBLIC_URL", cls.public_url).rstrip("/"),
            client_ip_header=env.get("CLIENT_IP_HEADER", ""), static_dir=static if static.is_dir() else None,
            local=_flag(env.get("ROUTEKEEPER_LOCAL")),
            api_key=env.get("RWGPS_API_KEY", ""), auth_token=env.get("RWGPS_AUTH_TOKEN", ""),
            compare_at_once=_count(env.get("COMPARE_AT_ONCE"), cls.compare_at_once),
        )
        if s.local and s.secure_cookies:
            # The personal token would let every visitor read that person's private routes and rides.
            raise RuntimeError("ROUTEKEEPER_LOCAL must not be set on a public (https) server")
        return s
