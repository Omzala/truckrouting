"""Forecasts, and how to read one at the moment a truck passes."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

HOUR = timedelta(hours=1)


class ForecastOutOfRangeError(Exception):
    """The requested moment is outside the hours this forecast covers."""


@dataclass(frozen=True, slots=True)
class Weather:
    """Conditions at one place and one moment."""

    wind_mph: float
    gust_mph: float | None
    rain_in_per_hr: float
    snow_in_per_hr: float
    temperature_f: float


@dataclass(frozen=True, slots=True)
class Forecast:
    """An hourly forecast for one place. Index 0 is `start`, which must fall on the hour.

    The columns do not all mean the same thing. Wind and temperature are readings taken *at* each
    hour. Gusts, rain and snow describe the hour that *ends* then, which is how weather services
    publish them: the 3 PM rain value is what fell between 2 and 3 PM.
    """

    start: datetime
    wind_mph: Sequence[float]
    gust_mph: Sequence[float | None]
    rain_in_per_hr: Sequence[float]
    snow_in_per_hr: Sequence[float]
    temperature_f: Sequence[float]

    def at(self, moment: datetime) -> Weather:
        """Read the forecast at `moment`.

        Wind and temperature are interpolated between the hours on either side. Rain, snow and
        gusts come from the hour the moment falls in, i.e. the value stamped at that hour's end.
        A truck passing at 2:20 PM gets the rain stamped 3 PM. Reading the 2 PM value instead would
        report the hour before it arrived.

        Values are rounded to what the driver sees, so the level shown always matches the number
        shown next to it.
        """
        position = (moment - self.start) / HOUR
        hour = math.floor(position)
        hour_end = hour + 1
        if hour < 0 or hour_end >= len(self.wind_mph):
            raise ForecastOutOfRangeError(f"{moment.isoformat()} is outside this forecast")

        into_hour = position - hour
        gust = self.gust_mph[hour_end]
        return Weather(
            wind_mph=round(_between(self.wind_mph, hour, into_hour), 1),
            gust_mph=None if gust is None else round(gust, 1),
            rain_in_per_hr=round(self.rain_in_per_hr[hour_end], 2),
            snow_in_per_hr=round(self.snow_in_per_hr[hour_end], 2),
            temperature_f=round(_between(self.temperature_f, hour, into_hour)),
        )


def _between(values: Sequence[float], hour: int, fraction: float) -> float:
    return values[hour] * (1 - fraction) + values[hour + 1] * fraction
