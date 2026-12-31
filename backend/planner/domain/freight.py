"""The country's busy freight corridors, and how rough each one will be in the next day.

A driver or dispatcher sees at a glance where the trouble is, before planning anything. The
corridors and their lookout towns are fixed (see scripts/build_corridors.py). Only the weather is
live.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import cache
from pathlib import Path as FilePath
from typing import Any, NamedTuple

from planner.domain.geo import Coordinate, Path, decode_polyline
from planner.domain.risk import RiskAssessment, RiskLevel, assess
from planner.domain.weather import Forecast, Weather

OUTLOOK_HOURS = 24

_FILE = FilePath(__file__).parent.parent / "data" / "freight_corridors.json"
_OUTLINE_PRECISION = 4


class Town(NamedTuple):
    label: str
    position: Coordinate


@dataclass(frozen=True, slots=True)
class FreightCorridor:
    highway: str
    area: str
    origin: Town
    destination: Town
    miles: int
    outline: Path
    lookouts: tuple[Town, ...]
    """Towns that stand for the weather along the way."""


@dataclass(frozen=True, slots=True)
class Sighting:
    """The weather at one lookout, at one hour."""

    town: Town
    moment: datetime
    weather: Weather
    risk: RiskAssessment


@dataclass(frozen=True, slots=True)
class CorridorOutlook:
    corridor: FreightCorridor
    levels: tuple[RiskLevel, ...]
    """The worst level anywhere along it, for each hour from now."""
    worst: Sighting


def corridor_outlook(
    corridor: FreightCorridor,
    forecasts: Mapping[Coordinate, Forecast],
    start: datetime,
    load_lb: int,
) -> CorridorOutlook:
    levels = []
    sightings = []
    for hour in range(OUTLOOK_HOURS + 1):
        moment = start + timedelta(hours=hour)
        now = []
        for town in corridor.lookouts:
            weather = forecasts[town.position].at(moment)
            now.append(Sighting(town, moment, weather, assess(weather, load_lb)))
        levels.append(max(sighting.risk.level for sighting in now))
        sightings += now
    # The first of the worst, since that is the one to plan around.
    return CorridorOutlook(corridor, tuple(levels), max(sightings, key=lambda s: s.risk.level))


@cache
def freight_corridors() -> tuple[FreightCorridor, ...]:
    return tuple(_read(item) for item in json.loads(_FILE.read_text(encoding="utf-8")))


def _read(item: dict[str, Any]) -> FreightCorridor:
    return FreightCorridor(
        highway=item["highway"],
        area=item["area"],
        origin=_town(*item["origin"]),
        destination=_town(*item["destination"]),
        miles=item["miles"],
        outline=Path.through(decode_polyline(item["outline"], _OUTLINE_PRECISION)),
        lookouts=tuple(_town(*town) for town in item["lookouts"]),
    )


def _town(label: str, lat: float, lon: float) -> Town:
    return Town(label, Coordinate(lat, lon))
