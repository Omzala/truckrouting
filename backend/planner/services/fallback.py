"""Turns to a backup when a service fails, and leaves the failed one alone for a while."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable, Sequence
from typing import Protocol

from planner.providers.errors import UnsupportedError, UpstreamError

logger = logging.getLogger(__name__)

PAUSE_SECONDS = 5 * 60


class Named(Protocol):
    @property
    def name(self) -> str: ...


class Fallback[S: Named]:
    """Interchangeable services, best first.

    Free public services refuse whole ranges of cloud addresses, or everyone behind an address that
    has used up its daily allowance. Such a service fails on every request, so asking it first each
    time would add its timeout to every trip.
    """

    def __init__(self, services: Sequence[S]) -> None:
        self._services = tuple(services)
        self._paused_until: dict[str, float] = {}

    def ask[T](self, question: Callable[[S], T]) -> tuple[S, T]:
        """Put `question` to one service after another. Returns the first to answer, and its answer.

        A paused service moves to the back of the line instead of out of it, because it is still
        better than no answer at all.
        """
        now = time.monotonic()
        line = sorted(self._services, key=lambda s: self._paused_until.get(s.name, 0) > now)
        for service in line:
            try:
                answer = question(service)
            except UnsupportedError:
                logger.info("%s does not cover this request", service.name)
            except UpstreamError as error:
                logger.warning("%s failed (%s), trying the next service", service.name, error)
                self._paused_until[service.name] = now + PAUSE_SECONDS
            else:
                self._paused_until.pop(service.name, None)
                return service, answer
        raise UpstreamError("No service is available")
