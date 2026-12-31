"""Looks at the weather on every freight corridor at once."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from planner.domain.freight import (
    OUTLOOK_HOURS,
    CorridorOutlook,
    corridor_outlook,
    freight_corridors,
)
from planner.services.forecasts import ForecastService

# A typical full trailer, and what the trip form starts with.
TYPICAL_LOAD_LB = 42_000


@dataclass(frozen=True, slots=True)
class FreightOutlook:
    start: datetime
    load_lb: int
    corridors: list[CorridorOutlook]
    source: str


class FreightWatch:
    def __init__(self, forecasts: ForecastService) -> None:
        self._forecasts = forecasts

    def outlook(self, now: datetime) -> FreightOutlook:
        """The next day on each corridor, the roughest first."""
        start = now.replace(minute=0, second=0, microsecond=0)
        corridors = freight_corridors()
        forecasts = self._forecasts.covering(
            [town.position for corridor in corridors for town in corridor.lookouts],
            start,
            start + timedelta(hours=OUTLOOK_HOURS),
        )
        outlooks = [
            corridor_outlook(corridor, forecasts.by_position, start, TYPICAL_LOAD_LB)
            for corridor in corridors
        ]
        # By the worst hour, then by how many hours are bad.
        outlooks.sort(key=lambda o: (max(o.levels), sum(o.levels)), reverse=True)
        return FreightOutlook(start, TYPICAL_LOAD_LB, outlooks, forecasts.source.name)
