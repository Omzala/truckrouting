"""Open-Meteo's place search, the backup for Photon. It knows towns and ZIP codes, not streets."""

from __future__ import annotations

from planner.domain.geo import Coordinate
from planner.domain.places import PlaceMatch
from planner.domain.regions import region_code
from planner.providers.errors import UpstreamError
from planner.providers.geocoding.base import COUNTRIES
from planner.providers.http import JsonClient


class OpenMeteoGeocoder:
    name = "Open-Meteo geocoding"

    def __init__(self, client: JsonClient) -> None:
        self._client = client

    def search(self, text: str) -> list[PlaceMatch]:
        town = text.split(",")[0].strip()  # it matches names only, so "Dallas, TX" finds nothing
        answer = self._client.get("/v1/search", {"name": town, "count": 20, "language": "en"})
        if answer.get("error"):
            raise UpstreamError(f"Open-Meteo refused the search: {answer.get('reason')}")
        return [
            PlaceMatch(
                label=f"{place['name']}, {region_code(place.get('admin1'))}",
                detail=", ".join(filter(None, (place.get("admin2"), COUNTRIES[country]))),
                position=Coordinate(place["latitude"], place["longitude"]),
            )
            for place in answer.get("results", [])
            if (country := place.get("country_code")) in COUNTRIES
        ]
