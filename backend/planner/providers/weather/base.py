"""What the planner needs from a weather service."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Protocol

from planner.domain.geo import Coordinate
from planner.domain.weather import Forecast


class WeatherSource(Protocol):
    name: str
    is_simulated: bool
    heatmap_cells: int
    """How many places the heatmap may ask about. Fewer for a source that is slow to answer."""

    def fetch(self, places: Sequence[Coordinate], start: datetime, end: datetime) -> list[Forecast]:
        """One hourly forecast per place, covering `start` to `end`. Both fall on the hour."""
