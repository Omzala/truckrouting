"""A made-up winter storm, for seeing the risk rules at work on a calm day.

The app always labels it as simulated. The storm is fully determined by its three fields, so the
checkpoints and the heatmap, which are requested separately, see the same one.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from planner.domain.geo import Coordinate, distance_miles, travel
from planner.domain.weather import HOUR, Forecast

_DRIFT_MPH = 22
_DRIFT_BEARING = 75  # winter storms in North America usually track east-north-east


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
        moments = [start + i * HOUR for i in range((end - start) // HOUR + 1)]
        track = [
            travel(self.centre, _DRIFT_BEARING, _DRIFT_MPH * ((moment - self.peak) / HOUR))
            for moment in moments
        ]
        return [self._forecast(place, start, track) for place in places]

    def _forecast(
        self, place: Coordinate, start: datetime, track: Sequence[Coordinate]
    ) -> Forecast:
        winds, rains, snows, temperatures = [], [], [], []
        for centre in track:
            reach = distance_miles(place, centre) / self.radius_miles
            strength = math.exp(-(reach**2))
            core = strength**2  # snow and rain fall closer to the centre than the wind reaches
            cold = 1 / (1 + math.exp(-(place.lat - centre.lat) * 69 / (self.radius_miles / 3)))
            winds.append(9 + 45 * strength)
            snows.append(2.6 * core * cold)
            rains.append(0.7 * core * (1 - cold))
            temperatures.append(44 - 20 * strength * cold - 6 * cold)
        return Forecast(
            start=start,
            wind_mph=winds,
            gust_mph=[wind * 1.35 for wind in winds],
            rain_in_per_hr=rains,
            snow_in_per_hr=snows,
            temperature_f=temperatures,
        )
