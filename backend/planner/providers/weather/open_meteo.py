"""Open-Meteo: hourly forecasts for many places in one request, with no API key.

For the United States it blends NOAA's HRRR (3 km grid, first two days) and GFS models.
"""

from __future__ import annotations

from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from itertools import batched, chain
from typing import Any

from planner.domain.geo import Coordinate
from planner.domain.weather import Forecast
from planner.providers.errors import UpstreamError
from planner.providers.http import JsonClient

PLACES_PER_REQUEST = 100
PARALLEL_REQUESTS = 4

# Ten variables still count as one request. More would use up the free allowance faster.
_VARIABLES = (
    "wind_speed_10m",
    "wind_gusts_10m",
    "wind_direction_10m",
    "rain",
    "showers",
    "snowfall",
    "temperature_2m",
    "visibility",
    "cloud_cover",
    "weather_code",
)
_INCHES_PER = {"inch": 1.0, "cm": 1 / 2.54, "mm": 1 / 25.4}
_MILES_PER = {"ft": 1 / 5280, "m": 1 / 1609.344}
_FEET_PER_METER = 3.28084
# Codes 95 to 99 of the World Meteorological Organization's list are thunderstorms.
_FIRST_THUNDER_CODE = 95


class OpenMeteo:
    name = "Open-Meteo"
    is_simulated = False
    # Every place counts towards a free allowance of 600 a minute and 10,000 a day.
    heatmap_cells = 150

    def __init__(self, client: JsonClient, api_key: str | None = None) -> None:
        self._client = client
        self._credentials = {"apikey": api_key} if api_key else {}

    def fetch(self, places: Sequence[Coordinate], start: datetime, end: datetime) -> list[Forecast]:
        batches = list(batched(places, PLACES_PER_REQUEST, strict=False))
        with ThreadPoolExecutor(PARALLEL_REQUESTS) as pool:
            answers = pool.map(lambda batch: self._fetch_batch(batch, start, end), batches)
            return list(chain.from_iterable(answers))

    def _fetch_batch(
        self, places: Sequence[Coordinate], start: datetime, end: datetime
    ) -> list[Forecast]:
        answer = self._client.get(
            "/v1/forecast",
            {
                "latitude": ",".join(f"{p.lat:.2f}" for p in places),
                "longitude": ",".join(f"{p.lon:.2f}" for p in places),
                "hourly": ",".join(_VARIABLES),
                "wind_speed_unit": "mph",
                "precipitation_unit": "inch",
                "temperature_unit": "fahrenheit",
                "timezone": "GMT",
                "start_hour": f"{start:%Y-%m-%dT%H:%M}",
                "end_hour": f"{end:%Y-%m-%dT%H:%M}",
                **self._credentials,
            },
        )
        if isinstance(answer, dict):  # one place comes back as an object, several as a list
            if answer.get("error"):
                raise UpstreamError(f"Open-Meteo refused the request: {answer.get('reason')}")
            answer = [answer]
        if len(answer) != len(places):
            raise UpstreamError("Open-Meteo left out some of the places")
        return [_parse(place, start) for place in answer]


def _parse(answer: dict[str, Any], start: datetime) -> Forecast:
    hourly = answer["hourly"]
    if hourly["time"][0] != f"{start:%Y-%m-%dT%H:%M}":
        raise UpstreamError("Open-Meteo sent different hours than requested")

    def miles(variable: str) -> list[float | None]:
        factor = _MILES_PER[answer["hourly_units"][variable]]
        return [None if value is None else value * factor for value in hourly[variable]]

    def inches(variable: str) -> list[float]:
        # Trust the unit the answer declares. Snow is in centimetres by default while rain is in
        # millimetres, so assuming either would be a tenfold error.
        factor = _INCHES_PER[answer["hourly_units"][variable]]
        return [value * factor for value in _without_gaps(hourly[variable])]

    return Forecast(
        start=start,
        wind_mph=_without_gaps(hourly["wind_speed_10m"]),
        gust_mph=hourly["wind_gusts_10m"],
        # Open-Meteo splits liquid rain into steady rain and convective showers.
        rain_in_per_hr=[a + b for a, b in zip(inches("rain"), inches("showers"), strict=True)],
        snow_in_per_hr=inches("snowfall"),
        temperature_f=_without_gaps(hourly["temperature_2m"]),
        wind_from=hourly["wind_direction_10m"],
        visibility_miles=miles("visibility"),
        cloud_percent=hourly["cloud_cover"],
        has_thunder=[(code or 0) >= _FIRST_THUNDER_CODE for code in hourly["weather_code"]],
        elevation_ft=answer["elevation"] * _FEET_PER_METER,
    )


def _without_gaps(values: Sequence[float | None]) -> list[float]:
    """Fill a missing hour with the one before it. A series with nothing in it is an error."""
    known = next((v for v in values if v is not None), None)
    if known is None:
        raise UpstreamError("Open-Meteo has no forecast for one of the places")
    filled: list[float] = []
    for value in values:
        known = known if value is None else value
        filled.append(known)
    return filled
