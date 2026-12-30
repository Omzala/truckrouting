"""MET Norway, the backup when Open-Meteo is down or has rate-limited us.

Open-Meteo limits free use by IP address, and cloud hosts share theirs between many customers, so a
hosted app can be refused through no fault of its own. MET Norway limits by application instead.
It answers for one place per request, which makes it the slower choice.
"""

from __future__ import annotations

from bisect import bisect_right
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Any

from planner.domain.geo import Coordinate
from planner.domain.weather import HOUR, Forecast
from planner.providers.errors import UpstreamError
from planner.providers.http import JsonClient

REQUESTS_PER_SECOND = 18  # their terms allow 20
PARALLEL_REQUESTS = 12

_MPH_PER_MPS = 2.236936
_INCHES_PER_MM = 1 / 25.4
# Fresh snow is about seven times as deep as the water in it. Open-Meteo uses the same ratio.
_SNOW_DEPTH_PER_WATER = 7
_SNOW_BELOW_C = 1.0


class MetNorway:
    name = "MET Norway"
    is_simulated = False
    heatmap_cells = 90  # five seconds' worth of requests

    def __init__(self, client: JsonClient) -> None:
        self._client = client

    def fetch(self, places: Sequence[Coordinate], start: datetime, end: datetime) -> list[Forecast]:
        with ThreadPoolExecutor(PARALLEL_REQUESTS) as pool:
            return list(pool.map(lambda place: self._fetch_one(place, start, end), places))

    def _fetch_one(self, place: Coordinate, start: datetime, end: datetime) -> Forecast:
        answer = self._client.get(
            "/weatherapi/locationforecast/2.0/compact",
            {"lat": round(place.lat, 2), "lon": round(place.lon, 2)},
        )
        return _parse(answer["properties"]["timeseries"], start, end)


def _parse(series: list[dict[str, Any]], start: datetime, end: datetime) -> Forecast:
    times = [datetime.fromisoformat(entry["time"]) for entry in series]
    if end > times[-1]:
        raise UpstreamError("MET Norway does not forecast that far ahead")

    winds, temperatures, rains, snows = [], [], [], []
    for offset in range((end - start) // HOUR + 1):
        # The forecast begins at the current hour. Earlier hours only pad the start.
        hour = max(start + offset * HOUR, times[0])
        winds.append(_reading(series, times, hour, "wind_speed") * _MPH_PER_MPS)
        celsius = _reading(series, times, hour, "air_temperature")
        temperatures.append(celsius * 9 / 5 + 32)

        # Forecast columns describe the hour that ends at `hour`, so ask about the one before it.
        water = _water_in_hour_from(series, times, max(hour - HOUR, times[0])) * _INCHES_PER_MM
        is_snow = celsius <= _SNOW_BELOW_C
        rains.append(0.0 if is_snow else water)
        snows.append(water * _SNOW_DEPTH_PER_WATER if is_snow else 0.0)

    return Forecast(
        start=start,
        wind_mph=winds,
        gust_mph=[None] * len(winds),  # not published outside the Nordic countries
        rain_in_per_hr=rains,
        snow_in_per_hr=snows,
        temperature_f=temperatures,
    )


def _reading(
    series: list[dict[str, Any]], times: list[datetime], moment: datetime, name: str
) -> float:
    """Interpolate, because the forecast goes from hourly to six-hourly after about two days."""
    before = bisect_right(times, moment) - 1
    after = min(before + 1, len(times) - 1)
    a, b = (float(series[i]["data"]["instant"]["details"][name]) for i in (before, after))
    gap = times[after] - times[before]
    return a + (b - a) * ((moment - times[before]) / gap) if gap else a


def _water_in_hour_from(
    series: list[dict[str, Any]], times: list[datetime], moment: datetime
) -> float:
    """Millimetres of rain, or melted snow, in the hour that begins at `moment`."""
    data = series[bisect_right(times, moment) - 1]["data"]
    for period, hours in (("next_1_hours", 1), ("next_6_hours", 6)):
        if period in data:
            return float(data[period]["details"]["precipitation_amount"]) / hours
    raise UpstreamError(f"MET Norway has no precipitation for {moment:%Y-%m-%d %H}Z")
