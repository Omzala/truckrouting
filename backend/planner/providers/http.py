"""A strict HTTP client for third-party JSON APIs."""

from __future__ import annotations

import json
import logging
import threading
import time
from collections.abc import Mapping
from typing import Any

import httpx

from planner.providers.errors import UpstreamError

logger = logging.getLogger(__name__)

# The largest answer expected is a coast-to-coast route in full detail, at a few megabytes.
MAX_RESPONSE_BYTES = 25_000_000
RETRY_STATUSES = frozenset({502, 503, 504})
# Read timeouts are left out: the service is slow, and asking twice only doubles the wait.
RETRY_ERRORS = (httpx.ConnectError, httpx.ConnectTimeout, httpx.RemoteProtocolError)


class JsonClient:
    """Talks to one API, whose address comes from settings and never from a user.

    It does not follow redirects, so a compromised service cannot send our server somewhere else.
    It caps how much it will read. Failures are logged by host and status only, because the full
    URL holds a driver's location.
    """

    def __init__(
        self,
        base_url: str,
        *,
        user_agent: str,
        headers: Mapping[str, str] | None = None,
        requests_per_second: float | None = None,
        read_timeout: float = 12.0,
    ) -> None:
        self._http = httpx.Client(
            base_url=base_url,
            headers={"User-Agent": user_agent, "Accept": "application/json", **(headers or {})},
            timeout=httpx.Timeout(read_timeout, connect=5.0),
            follow_redirects=False,
        )
        self._pacer = Pacer(requests_per_second) if requests_per_second else None

    def get(self, path: str, params: Mapping[str, Any]) -> Any:
        return self._send(self._http.build_request("GET", path, params=dict(params)))

    def post(self, path: str, body: Mapping[str, Any]) -> Any:
        return self._send(self._http.build_request("POST", path, json=body))

    def _send(self, request: httpx.Request) -> Any:
        """Return the decoded body of a 200 or 400 answer, trying once more on a brief outage.

        These APIs use 400 for "I understood, but no", with a reason in the body. The caller
        decides what that means.
        """
        try:
            status, body = self._attempt_twice(request)
        except httpx.TransportError as error:
            raise self._failure(request, type(error).__name__) from error
        if status not in (200, 400):
            raise self._failure(request, f"HTTP {status}")
        try:
            return json.loads(body)
        except ValueError as error:
            raise self._failure(request, "a body that is not JSON") from error

    def _attempt_twice(self, request: httpx.Request) -> tuple[int, bytes]:
        try:
            status, body = self._attempt(request)
        except RETRY_ERRORS:
            return self._attempt(request)
        return self._attempt(request) if status in RETRY_STATUSES else (status, body)

    def _attempt(self, request: httpx.Request) -> tuple[int, bytes]:
        if self._pacer:
            self._pacer.wait()
        response = self._http.send(request, stream=True)
        try:
            body = bytearray()
            for chunk in response.iter_bytes():
                body += chunk
                if len(body) > MAX_RESPONSE_BYTES:
                    raise self._failure(request, "an oversized body")
            return response.status_code, bytes(body)
        finally:
            response.close()

    @staticmethod
    def _failure(request: httpx.Request, what: str) -> UpstreamError:
        logger.warning("%s answered with %s", request.url.host, what)
        return UpstreamError(f"{request.url.host} answered with {what}")


class Pacer:
    """Spaces requests out, to respect the rate limits of free public servers."""

    def __init__(self, per_second: float) -> None:
        self._gap = 1 / per_second
        self._next = 0.0
        self._lock = threading.Lock()

    def wait(self) -> None:
        with self._lock:
            now = time.monotonic()
            starts = max(now, self._next)
            self._next = starts + self._gap
        time.sleep(starts - now)
