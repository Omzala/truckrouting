"""What the planner needs from a place search service."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from planner.domain.geo import Coordinate

COUNTRIES = {"US": "United States", "CA": "Canada", "MX": "Mexico"}


@dataclass(frozen=True, slots=True)
class PlaceMatch:
    label: str
    """What the driver sees once the place is chosen, such as "Springfield, IL"."""
    detail: str
    """Tells apart places with the same label, such as "Sangamon County, United States"."""
    position: Coordinate


class Geocoder(Protocol):
    name: str

    def search(self, text: str) -> list[PlaceMatch]:
        """Places in North America that match `text`, best first."""


def region_code(name: str | None) -> str:
    """Drivers write "Dallas, TX", but geocoders answer "Texas"."""
    return _REGION_CODES.get(name or "", name or "")


_REGION_CODES = {
    "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR", "California": "CA",
    "Colorado": "CO", "Connecticut": "CT", "Delaware": "DE", "District of Columbia": "DC",
    "Florida": "FL", "Georgia": "GA", "Hawaii": "HI", "Idaho": "ID", "Illinois": "IL",
    "Indiana": "IN", "Iowa": "IA", "Kansas": "KS", "Kentucky": "KY", "Louisiana": "LA",
    "Maine": "ME", "Maryland": "MD", "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN",
    "Mississippi": "MS", "Missouri": "MO", "Montana": "MT", "Nebraska": "NE", "Nevada": "NV",
    "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY",
    "North Carolina": "NC", "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK", "Oregon": "OR",
    "Pennsylvania": "PA", "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD",
    "Tennessee": "TN", "Texas": "TX", "Utah": "UT", "Vermont": "VT", "Virginia": "VA",
    "Washington": "WA", "West Virginia": "WV", "Wisconsin": "WI", "Wyoming": "WY",
    "Alberta": "AB", "British Columbia": "BC", "Manitoba": "MB", "New Brunswick": "NB",
    "Newfoundland and Labrador": "NL", "Northwest Territories": "NT", "Nova Scotia": "NS",
    "Nunavut": "NU", "Ontario": "ON", "Prince Edward Island": "PE", "Quebec": "QC",
    "Saskatchewan": "SK", "Yukon": "YT",
}  # fmt: skip
