"""Where the sun is, seen from a place on the road.

The low-precision formulas of the Astronomical Almanac. They are good to about a hundredth of a
degree this century, which is far finer than a windscreen needs.
"""

from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta
from typing import NamedTuple

from planner.domain.geo import Coordinate

_J2000 = datetime(2000, 1, 1, 12, tzinfo=UTC)

# Civil twilight ends when the sun is this far below the horizon. Then it is dark.
DARK_BELOW = -6.0


class Sun(NamedTuple):
    azimuth: float
    """Compass direction, in degrees."""
    elevation: float
    """Degrees above the horizon, negative after sunset."""

    @property
    def is_down(self) -> bool:
        return self.elevation < DARK_BELOW


def sun_at(place: Coordinate, moment: datetime) -> Sun:
    days = (moment - _J2000) / timedelta(days=1)
    anomaly = math.radians(357.528 + 0.9856003 * days)
    longitude = math.radians(
        280.46 + 0.9856474 * days + 1.915 * math.sin(anomaly) + 0.02 * math.sin(2 * anomaly)
    )
    tilt = math.radians(23.439 - 0.0000004 * days)
    declination = math.asin(math.sin(tilt) * math.sin(longitude))
    ascension = math.atan2(math.cos(tilt) * math.sin(longitude), math.cos(longitude))

    sidereal = math.radians((280.46062 + 360.98564737 * days + place.lon) % 360)
    hour_angle = sidereal - ascension
    lat = math.radians(place.lat)
    elevation = math.asin(
        math.sin(lat) * math.sin(declination)
        + math.cos(lat) * math.cos(declination) * math.cos(hour_angle)
    )
    azimuth = math.atan2(
        -math.sin(hour_angle),
        math.tan(declination) * math.cos(lat) - math.sin(lat) * math.cos(hour_angle),
    )
    return Sun(math.degrees(azimuth) % 360, math.degrees(elevation))
