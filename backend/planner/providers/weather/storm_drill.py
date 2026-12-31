"""A made-up winter storm, for seeing the risk rules at work on a calm day.

The app always labels it as simulated. The storm is fully determined by its three fields, so the
checkpoints and the heatmap, which are requested separately, see the same one.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from planner.domain.geo import (
    MILES_PER_DEGREE_LAT,
    Coordinate,
    bearing_degrees,
    distance_miles,
    travel,
)
from planner.domain.weather import HOUR, Forecast

# How far the storm moves in an hour, as a share of its own radius: 22 miles for the largest one.
_DRIFT = 0.2
_DRIFT_BEARING = 75  # winter storms in North America usually track east-north-east
# From the direction outwards from the storm to the one its wind comes from, seen from above.
_WIND_ANGLE = 70


@dataclass(frozen=True, slots=True)
class StormDrill:
    centre: Coordinate
    """Where the storm is at `peak`."""
    peak: datetime
    radius_miles: float

    name = "Simulated storm"
    is_simulated = True
    heatmap_cells = 200

    def fetch(self, places: Sequence[Coordinate], start: datetime, end: datetime) -> list[Forecast]:
        hours = [start + i * HOUR for i in range((end - start) // HOUR + 1)]
        # Wind is a reading on the hour. Rain and snow are totals for the hour before it, so they
        # fall where the storm was in the middle of that hour.
        on_the_hour = [self._centre_at(hour) for hour in hours]
        in_the_hour_before = [self._centre_at(hour - HOUR / 2) for hour in hours]
        return [self._forecast(p, start, on_the_hour, in_the_hour_before) for p in places]

    def _centre_at(self, moment: datetime) -> Coordinate:
        miles = _DRIFT * self.radius_miles * ((moment - self.peak) / HOUR)
        return travel(self.centre, _DRIFT_BEARING, miles)

    def _forecast(
        self,
        place: Coordinate,
        start: datetime,
        on_the_hour: Sequence[Coordinate],
        in_the_hour_before: Sequence[Coordinate],
    ) -> Forecast:
        winds, temperatures, directions, visibilities = [], [], [], []
        for centre in on_the_hour:
            strength, cold = self._strength(place, centre), self._cold(place, centre)
            winds.append(9 + 45 * strength)
            temperatures.append(44 - 20 * strength * cold - 6 * cold)
            # North of the equator, wind turns anticlockwise around a storm and a little inwards.
            directions.append((bearing_degrees(centre, place) + _WIND_ANGLE) % 360)
            visibilities.append(max(0.1, 10 * (1 - strength * cold) ** 3))

        rains, snows = [], []
        for centre in in_the_hour_before:
            core = self._strength(place, centre) ** 2  # reaches less far than the wind does
            cold = self._cold(place, centre)
            snows.append(2.6 * core * cold)
            rains.append(0.7 * core * (1 - cold))

        return Forecast(
            start=start,
            wind_mph=winds,
            gust_mph=[wind * 1.35 for wind in winds],
            rain_in_per_hr=rains,
            snow_in_per_hr=snows,
            temperature_f=temperatures,
            wind_from=directions,
            visibility_miles=visibilities,
            cloud_percent=[100.0] * len(winds),
        )

    def _strength(self, place: Coordinate, centre: Coordinate) -> float:
        """1 at the centre, fading to nothing about two radii away."""
        return math.exp(-((distance_miles(place, centre) / self.radius_miles) ** 2))

    def _cold(self, place: Coordinate, centre: Coordinate) -> float:
        """0 on the mild south side of the storm, 1 on the freezing north side."""
        miles_north = (place.lat - centre.lat) * MILES_PER_DEGREE_LAT
        return 1 / (1 + math.exp(-miles_north / (self.radius_miles / 3)))
