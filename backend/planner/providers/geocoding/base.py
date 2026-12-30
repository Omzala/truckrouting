"""What the planner needs from a place search service."""

from __future__ import annotations

from typing import Protocol

from planner.domain.places import PlaceMatch

COUNTRIES = {"US": "United States", "CA": "Canada", "MX": "Mexico"}


class Geocoder(Protocol):
    name: str

    def search(self, text: str) -> list[PlaceMatch]:
        """Places in North America that match `text`, best first."""
