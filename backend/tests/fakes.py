"""Answers in the format of each third-party service."""

from __future__ import annotations

import itertools
import json
from collections.abc import Callable, Sequence
from datetime import datetime, timedelta
from typing import Any

import httpx

from planner.domain.geo import Coordinate, distance_miles, encode_polyline

METERS_PER_MILE = 1609.344


def road(*corners: Coordinate, spacing: float = 2) -> list[Coordinate]:
    """Straight lines between corners, with a point every `spacing` miles."""
    points = [corners[0]]
    for a, b in itertools.pairwise(corners):
        steps = max(1, round(distance_miles(a, b) / spacing))
        points += [
            Coordinate(a.lat + (b.lat - a.lat) * i / steps, a.lon + (b.lon - a.lon) * i / steps)
            for i in range(1, steps + 1)
        ]
    return points


def valhalla_trip(points: Sequence[Coordinate], mph: float = 60, name: str = "I 80 West") -> dict:
    miles = sum(distance_miles(a, b) for a, b in itertools.pairwise(points))
    end = len(points) - 1
    return {
        "legs": [
            {
                "shape": encode_polyline(points, 6),
                "summary": {"length": miles, "time": miles / mph * 3600},
                "maneuvers": [
                    {
                        "type": 1,
                        "begin_shape_index": 0,
                        "end_shape_index": end,
                        "length": miles,
                        "time": miles / mph * 3600,
                        "street_names": [name],
                    },
                    {  # arriving takes no time and covers no distance
                        "type": 4,
                        "begin_shape_index": end,
                        "end_shape_index": end,
                        "length": 0,
                        "time": 0,
                    },
                ],
            }
        ],
        "status": 0,
        "units": "miles",
    }


def valhalla_answer(*trips: dict) -> dict:
    return {"trip": trips[0], "alternates": [{"trip": t} for t in trips[1:]]}


def osrm_answer(*roads: Sequence[Coordinate], mph: Sequence[float] | None = None) -> dict:
    return {
        "code": "Ok",
        "routes": [
            _osrm_route(points, speed)
            for points, speed in zip(roads, mph or [60] * len(roads), strict=True)
        ],
    }


def _osrm_route(points: Sequence[Coordinate], mph: float) -> dict:
    """OSRM sends a shape per step and a last step, "arrive", that stays where it is."""
    steps = [
        {
            "geometry": encode_polyline([a, b], 6),
            "distance": distance_miles(a, b) * METERS_PER_MILE,
            "duration": distance_miles(a, b) / mph * 3600,
            "ref": "I 80; US 6",
        }
        for a, b in itertools.pairwise(points)
    ]
    end = encode_polyline([points[-1]] * 2, 6)
    return {"legs": [{"steps": [*steps, {"geometry": end, "distance": 0, "duration": 0}]}]}


def open_meteo(
    request: httpx.Request,
    *,
    wind: Callable[[float, float], float] = lambda lat, lon: 8,
    snowfall_unit: str = "inch",
) -> httpx.Response:
    """Answers for whichever places and hours were requested. `wind` depends on the place."""
    params = request.url.params
    start = datetime.fromisoformat(params["start_hour"])
    end = datetime.fromisoformat(params["end_hour"])
    hours = int((end - start) / timedelta(hours=1)) + 1
    places = [
        open_meteo_place(start, hours, wind=wind(float(lat), float(lon)), unit=snowfall_unit)
        for lat, lon in zip(
            params["latitude"].split(","), params["longitude"].split(","), strict=True
        )
    ]
    return httpx.Response(200, json=places if len(places) > 1 else places[0])


def open_meteo_place(
    start: datetime,
    hours: int,
    *,
    wind: float = 8,
    rain: float = 0,
    showers: float = 0,
    snowfall: float = 0,
    unit: str = "inch",
) -> dict[str, Any]:
    def column(value: float) -> list[float]:
        return [value] * hours

    return {
        "elevation": 300.0,
        "hourly_units": {
            "rain": "inch", "showers": "inch", "snowfall": unit, "visibility": "ft",
        },
        "hourly": {
            "time": [f"{start + timedelta(hours=h):%Y-%m-%dT%H:%M}" for h in range(hours)],
            "wind_speed_10m": column(wind),
            "wind_gusts_10m": column(wind * 1.5),
            "wind_direction_10m": column(270),
            "rain": column(rain),
            "showers": column(showers),
            "snowfall": column(snowfall),
            "temperature_2m": column(31),
            "visibility": column(52_800),
            "cloud_cover": column(80),
            "weather_code": column(3),
        },
    }  # fmt: skip


def met_norway_entry(
    moment: datetime, *, wind_mps: float, celsius: float, millimetres: float, hours: int = 1
) -> dict[str, Any]:
    return {
        "time": f"{moment:%Y-%m-%dT%H:%M:%SZ}",
        "data": {
            "instant": {"details": {"wind_speed": wind_mps, "air_temperature": celsius}},
            f"next_{hours}_hours": {"details": {"precipitation_amount": millimetres}},
        },
    }


def sent_json(request: httpx.Request) -> Any:
    return json.loads(request.content)


def nws_answer(*alerts: dict[str, Any]) -> dict[str, Any]:
    return {"type": "FeatureCollection", "features": [{"properties": alert} for alert in alerts]}


def nws_alert(
    event: str = "Winter Storm Warning",
    *,
    onset: datetime,
    ends: datetime | None,
    severity: str = "Severe",
    message: str = "Alert",
) -> dict[str, Any]:
    """The parts of an alert that are used, out of about thirty."""
    return {
        "event": event,
        "severity": severity,
        "messageType": message,
        "effective": (onset - timedelta(hours=6)).isoformat(),
        "onset": onset.isoformat(),
        "expires": (onset + timedelta(hours=2)).isoformat(),
        "ends": ends and ends.isoformat(),
        "senderName": "NWS Hastings NE",
    }
