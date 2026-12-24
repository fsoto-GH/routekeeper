"""Request limits, kept in memory.  They assume one server process."""
from __future__ import annotations

import math
import time
from collections import OrderedDict, deque
from typing import Callable


class RateLimiter:
    """At most `count` requests per `seconds` for each key (sliding window)."""

    def __init__(self, count: int, seconds: float, clock: Callable[[], float] = time.monotonic, max_keys: int = 10_000):
        self.count, self.seconds, self._clock, self._max_keys = count, seconds, clock, max_keys
        self._hits: OrderedDict[str, deque[float]] = OrderedDict()

    def hit(self, key: str) -> int:
        """Record a request.  Returns 0 if allowed, else the seconds to wait."""
        now = self._clock()
        q = self._hits.setdefault(key, deque())
        self._hits.move_to_end(key)
        while q and q[0] <= now - self.seconds:
            q.popleft()
        if len(q) >= self.count:
            return max(1, math.ceil(q[0] + self.seconds - now))
        q.append(now)
        while len(self._hits) > self._max_keys:
            self._hits.popitem(last=False)
        return 0


class BodyLimit:
    """Stop reading a request once its body passes the limit for its path."""

    def __init__(self, app, limit: int, small: int = 64_000, large_path: str = "/api/compare"):
        self.app, self.limit, self.small, self.large_path = app, limit, small, large_path

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        limit = self.limit if scope["path"] == self.large_path else self.small
        declared = next((v for k, v in scope["headers"] if k == b"content-length"), b"")
        if declared.isdigit() and int(declared) > limit:
            return await self._refuse(send)
        seen, started, refused = 0, False, False

        async def limited():
            nonlocal seen, refused
            message = await receive()
            if message["type"] == "http.request":
                seen += len(message.get("body", b""))
                if seen > limit:
                    refused = True
                    raise _TooLarge()
            return message

        async def watched(message):
            nonlocal started
            if refused and not started:
                return  # the app turned the interruption into its own error; ours is clearer
            started = True
            await send(message)

        try:
            await self.app(scope, limited, watched)
        except Exception:  # may arrive wrapped by the middleware in between
            if not refused:
                raise
        if refused and not started:
            await self._refuse(send)

    @staticmethod
    async def _refuse(send):
        body = b'{"detail":"Those files are too large to compare."}'
        await send({"type": "http.response.start", "status": 413, "headers": [
            (b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()), (b"connection", b"close")]})
        await send({"type": "http.response.body", "body": body})


class _TooLarge(Exception):
    pass
