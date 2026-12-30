"""Finds the places a driver types."""

from __future__ import annotations

import logging
from collections.abc import Sequence

from django.core.cache import cache

from planner.providers.errors import UpstreamError
from planner.providers.geocoding.base import Geocoder, PlaceMatch

logger = logging.getLogger(__name__)

MAX_MATCHES = 6
CACHE_SECONDS = 24 * 60 * 60


class PlaceSearch:
    def __init__(self, geocoders: Sequence[Geocoder]) -> None:
        self._geocoders = geocoders

    def search(self, text: str) -> list[PlaceMatch]:
        text = " ".join(text.lower().split())
        key = f"places/{text.encode().hex()}"
        matches: list[PlaceMatch] | None = cache.get(key)
        if matches is None:
            matches = self._ask(text)
            cache.set(key, matches, CACHE_SECONDS)
        return matches

    def _ask(self, text: str) -> list[PlaceMatch]:
        for geocoder in self._geocoders:
            try:
                matches = geocoder.search(text)
            except UpstreamError:
                logger.warning("%s is unavailable, trying the next geocoder", geocoder.name)
                continue
            # Maps often hold one town twice, as a point and as an area. Keep the first of each.
            unique: dict[tuple[str, str], PlaceMatch] = {}
            for match in matches:
                unique.setdefault((match.label, match.detail), match)
            return list(unique.values())[:MAX_MATCHES]
        raise UpstreamError("No place search service is available")
