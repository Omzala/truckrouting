"""Finds the places a driver types."""

from __future__ import annotations

from collections.abc import Sequence

from django.core.cache import cache

from planner.domain.places import PlaceMatch, find_towns
from planner.providers.errors import UpstreamError
from planner.providers.geocoding.base import Geocoder
from planner.services.fallback import Fallback

MAX_MATCHES = 6
CACHE_SECONDS = 24 * 60 * 60

# With this many towns to choose from, the driver is most likely typing one of them.
ENOUGH_TOWNS = 3


class PlaceSearch:
    """Looks through the bundled towns first and asks a geocoder for the rest.

    Most trips go from town to town, and those answers come back in milliseconds. Geocoders are
    for what the list cannot know: street addresses, truck stops and the smallest places.
    """

    def __init__(self, geocoders: Sequence[Geocoder]) -> None:
        self._geocoders = Fallback(geocoders)

    def search(self, text: str) -> list[PlaceMatch]:
        towns = find_towns(text, MAX_MATCHES)
        is_exact = any(town.label.lower() == text.strip().lower() for town in towns)
        if is_exact or len(towns) >= ENOUGH_TOWNS:
            return towns
        try:
            others = self._ask_geocoder(" ".join(text.lower().split()))
        except UpstreamError:
            if not towns:
                raise
            others = []
        known = {town.label for town in towns}
        # Maps often hold one place twice, as a point and as an area. Keep the first of each.
        unique = {(m.label, m.detail): m for m in reversed(others) if m.label not in known}
        return [*towns, *reversed(unique.values())][:MAX_MATCHES]

    def _ask_geocoder(self, text: str) -> list[PlaceMatch]:
        key = f"places/{text.encode().hex()}"
        matches: list[PlaceMatch] | None = cache.get(key)
        if matches is None:
            _, matches = self._geocoders.ask(lambda geocoder: geocoder.search(text))
            cache.set(key, matches, CACHE_SECONDS)
        return matches
