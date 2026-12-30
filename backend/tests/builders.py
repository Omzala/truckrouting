"""Small factories, so that each test states only what it is about."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from planner.domain.geo import Coordinate, Path
from planner.domain.routes import DriveClock, Route
from planner.domain.weather import Forecast, Weather

NOON = datetime(2026, 12, 30, 12, tzinfo=UTC)
NEBRASKA = Coordinate(40, -100)


def weather(wind: float = 5, rain: float = 0, snow: float = 0) -> Weather:
    return Weather(wind, wind, rain, snow, 40)


def forecast(
    hours: int = 72,
    start: datetime = NOON,
    wind: Callable[[int], float] = lambda hour: 5,
    rain: Callable[[int], float] = lambda hour: 0,
    snow: Callable[[int], float] = lambda hour: 0,
) -> Forecast:
    """Each condition is a function of the hour index."""
    span = range(hours)
    return Forecast(
        start=start,
        wind_mph=[wind(h) for h in span],
        gust_mph=[wind(h) for h in span],
        rain_in_per_hr=[rain(h) for h in span],
        snow_in_per_hr=[snow(h) for h in span],
        temperature_f=[40 for _ in span],
    )


def straight_road(miles: float, start: Coordinate = NEBRASKA) -> Path:
    """A road due north, with a point about every mile."""
    degrees = miles / 69.0934  # miles per degree of latitude on the sphere used by `geo`
    count = max(2, round(miles) + 1)
    return Path.through(
        Coordinate(start.lat + degrees * i / (count - 1), start.lon) for i in range(count)
    )


def route(miles: float, mph: float = 60, start: Coordinate = NEBRASKA) -> Route:
    path = straight_road(miles, start)
    clock = DriveClock.from_sections([(path.length, path.length / mph * 3600)])
    return Route(path, clock, highways=("I-80",))


def hours(count: float) -> timedelta:
    return timedelta(hours=count)
