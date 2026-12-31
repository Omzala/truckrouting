"""Finds the official warnings along a route."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from django.core.cache import cache

from planner.domain.warnings import OfficialWarning, WarningOnRoute, Waypost, warnings_on_route
from planner.providers.alerts.national_weather_service import NationalWeatherService

# New warnings matter most in their first minutes, so these are not kept for long.
CACHE_SECONDS = 5 * 60


@dataclass(frozen=True, slots=True)
class RouteWarnings:
    warnings: list[WarningOnRoute]
    source: str


class OfficialWarnings:
    def __init__(self, service: NationalWeatherService) -> None:
        self._service = service

    def along(self, wayposts: Sequence[Waypost]) -> RouteWarnings:
        keys = [f"warnings/{w.position.lat:.2f}/{w.position.lon:.2f}" for w in wayposts]
        known: dict[str, list[OfficialWarning]] = cache.get_many(keys)
        missing = {
            key: waypost.position
            for key, waypost in zip(keys, wayposts, strict=True)
            if key not in known
        }
        if missing:
            fresh = dict(zip(missing, self._service.fetch(list(missing.values())), strict=True))
            cache.set_many(fresh, CACHE_SECONDS)
            known |= fresh
        return RouteWarnings(
            warnings_on_route(wayposts, [known[key] for key in keys]), self._service.name
        )
