"""Photon: search-as-you-type over OpenStreetMap, including street addresses and truck stops."""

from __future__ import annotations

from typing import Any

from planner.domain.geo import Coordinate
from planner.domain.places import PlaceMatch
from planner.domain.regions import region_code
from planner.providers.errors import UpstreamError
from planner.providers.geocoding.base import COUNTRIES
from planner.providers.http import JsonClient

_NORTH_AMERICA = "-170,14,-50,72"  # west, south, east, north
_MIDDLE_OF_US = {"lat": 39.5, "lon": -98.35, "zoom": 4}
_SETTLEMENTS = frozenset({"city", "district", "locality", "town", "village"})


class Photon:
    name = "Photon"

    def __init__(self, client: JsonClient) -> None:
        self._client = client

    def search(self, text: str) -> list[PlaceMatch]:
        answer = self._client.get(
            "/api/",
            {"q": text, "limit": 10, "lang": "en", "bbox": _NORTH_AMERICA, **_MIDDLE_OF_US},
        )
        if "features" not in answer:
            raise UpstreamError("Photon refused the search")
        matches = (_parse(feature) for feature in answer["features"])
        return [match for match in matches if match]


def _parse(feature: dict[str, Any]) -> PlaceMatch | None:
    about = feature["properties"]
    country = COUNTRIES.get(about.get("countrycode", ""))
    if not country:
        return None

    street = " ".join(filter(None, (about.get("housenumber"), about.get("street"))))
    name = about.get("name") or street
    region = region_code(about.get("state"))
    if about.get("type") in _SETTLEMENTS:
        label = [name, region]
        detail = [about.get("county"), country]
    else:
        label = [name, about.get("city"), region]
        detail = [street if street != name else None, about.get("postcode"), country]

    lon, lat = feature["geometry"]["coordinates"]
    return PlaceMatch(_join(label), _join(detail), Coordinate(lat, lon)) if name else None


def _join(parts: list[str | None]) -> str:
    return ", ".join(dict.fromkeys(part for part in parts if part))  # dict drops repeats
