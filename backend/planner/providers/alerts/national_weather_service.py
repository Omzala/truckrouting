"""The US National Weather Service: the warnings that are out right now, for any place in the US."""

from __future__ import annotations

import re
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Any

from planner.domain.geo import Coordinate
from planner.domain.warnings import OfficialWarning, Severity
from planner.providers.errors import UpstreamError
from planner.providers.http import JsonClient

PARALLEL_REQUESTS = 6

# Warnings that can stop or slow a truck. Others are out at the same time, such as for small boats,
# swimmers and air quality.
_MATTERS_TO_TRUCKS = re.compile(
    r"winter|snow|blizzard|ice|freezing|wind(?! chill)|dust|fog|smoke|flood|thunderstorm|tornado"
    r"|hurricane|tropical|squall|avalanche|extreme cold",
    re.IGNORECASE,
)


class NationalWeatherService:
    name = "National Weather Service"

    def __init__(self, client: JsonClient) -> None:
        self._client = client

    def fetch(self, places: Sequence[Coordinate]) -> list[list[OfficialWarning]]:
        """The warnings that are out for each place."""
        with ThreadPoolExecutor(PARALLEL_REQUESTS) as pool:
            return list(pool.map(self._fetch_one, places))

    def _fetch_one(self, place: Coordinate) -> list[OfficialWarning]:
        answer = self._client.get(
            "/alerts/active", {"point": f"{place.lat:.2f},{place.lon:.2f}", "status": "actual"}
        )
        if "features" not in answer:
            raise UpstreamError("The National Weather Service refused the request")
        found = (_parse(feature["properties"]) for feature in answer["features"])
        return [warning for warning in found if warning]


def _parse(about: dict[str, Any]) -> OfficialWarning | None:
    if about["messageType"] == "Cancel" or not _MATTERS_TO_TRUCKS.search(about["event"]):
        return None
    return OfficialWarning(
        event=about["event"],
        severity=Severity(about["severity"].lower()),
        # `effective` is when the message counts from, and `onset` when the weather is expected.
        starts=datetime.fromisoformat(about["onset"] or about["effective"]),
        # `expires` is when the message is due to be replaced, often long before the storm is over.
        ends=datetime.fromisoformat(about["ends"] or about["expires"]),
        office=about["senderName"],
    )
