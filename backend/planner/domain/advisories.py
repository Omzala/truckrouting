"""Hazards that depend on the road, the sun and the cold, and not only on how bad the weather is.

The risk level follows the brief's table and nothing else, so an advisory never changes it. These
are the things that table cannot see: a wind that is harmless from the front and dangerous from the
side, rain that freezes, or a low sun straight ahead.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from enum import StrEnum

from planner.domain.sun import Sun
from planner.domain.weather import Weather

# The part of the gusts that pushes against the side of the trailer. The National Weather Service
# warns about any gust from 46 mph, and a trailer feels a side wind long before that.
CROSSWIND_MPH = 35.0
# Rain can freeze on a road that is colder than the air.
FREEZING_RAIN_F = 34.0
# Dense fog, or a whiteout. The legal minimum to see and stop at 55 mph is not much more.
LOW_VISIBILITY_MILES = 0.5
# Below this, diesel without winter additives starts to thicken in the tank and the filters.
GELLING_F = 15.0

# A visor covers the sun once it is higher than this.
GLARE_BELOW = 12.0
GLARE_WITHIN = 25.0
GLARE_MAX_CLOUD_PERCENT = 60.0


class Hazard(StrEnum):
    CROSSWIND = "crosswind"
    ICE = "ice"
    LOW_VISIBILITY = "low_visibility"
    THUNDER = "thunder"
    GLARE = "glare"
    GELLING = "gelling"


class Side(StrEnum):
    LEFT = "left"
    RIGHT = "right"


@dataclass(frozen=True, slots=True)
class Advisory:
    hazard: Hazard
    reading: float | None = None
    """What was forecast: mph of crosswind, miles of visibility, or degrees Fahrenheit."""
    side: Side | None = None
    """Where a crosswind comes from, for a driver who looks ahead."""


def advise(weather: Weather, heading: float, sun: Sun) -> tuple[Advisory, ...]:
    """Everything to watch out for on a road that runs towards `heading`."""
    found = (
        _crosswind(weather, heading),
        _ice(weather),
        _low_visibility(weather),
        Advisory(Hazard.THUNDER) if weather.has_thunder else None,
        _glare(weather, heading, sun),
        _gelling(weather),
    )
    return tuple(advisory for advisory in found if advisory)


def _crosswind(weather: Weather, heading: float) -> Advisory | None:
    if weather.wind_from is None:
        return None
    strength = weather.wind_mph if weather.gust_mph is None else weather.gust_mph
    from_right = strength * math.sin(math.radians(weather.wind_from - heading))
    if abs(from_right) < CROSSWIND_MPH:
        return None
    side = Side.RIGHT if from_right > 0 else Side.LEFT
    return Advisory(Hazard.CROSSWIND, round(abs(from_right)), side)


def _ice(weather: Weather) -> Advisory | None:
    if weather.rain_in_per_hr > 0 and weather.temperature_f <= FREEZING_RAIN_F:
        return Advisory(Hazard.ICE, weather.temperature_f)
    return None


def _low_visibility(weather: Weather) -> Advisory | None:
    miles = weather.visibility_miles
    if miles is not None and miles <= LOW_VISIBILITY_MILES:
        return Advisory(Hazard.LOW_VISIBILITY, round(miles, 2))
    return None


def _glare(weather: Weather, heading: float, sun: Sun) -> Advisory | None:
    # Unknown cloud is not a clear sky. A warning that is often wrong soon goes unread.
    is_clear = weather.cloud_percent is not None and (
        weather.cloud_percent <= GLARE_MAX_CLOUD_PERCENT
    )
    off_axis = abs((sun.azimuth - heading + 180) % 360 - 180)
    if is_clear and 0 < sun.elevation <= GLARE_BELOW and off_axis <= GLARE_WITHIN:
        return Advisory(Hazard.GLARE)
    return None


def _gelling(weather: Weather) -> Advisory | None:
    if weather.temperature_f <= GELLING_F:
        return Advisory(Hazard.GELLING, weather.temperature_f)
    return None
