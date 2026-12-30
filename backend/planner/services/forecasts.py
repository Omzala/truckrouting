"""Gets forecasts for a set of places, sharing and reusing as many lookups as it can."""

from __future__ import annotations

import logging
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from django.core.cache import cache

from planner.domain.geo import Coordinate
from planner.domain.weather import HOUR, Forecast
from planner.providers.errors import UpstreamError
from planner.providers.weather.base import WeatherSource

logger = logging.getLogger(__name__)

# Forecast models publish new runs hourly at most.
CACHE_SECONDS = 30 * 60

# Free weather services count every place as one request and allow 600 a minute. A coast-to-coast
# trip sampled every 10 miles has over 800 checkpoints, so nearby ones share a lookup when needed.
MAX_PLACES = 380
CELL_SIZES_DEGREES = (0.01, 0.1, 0.2, 0.3, 0.5, 1.0)

# Requesting whole blocks of hours means a trip re-planned for an hour later is already cached.
BLOCK = timedelta(hours=6)


@dataclass(frozen=True, slots=True)
class Forecasts:
    by_position: Mapping[Coordinate, Forecast]
    source: str
    is_simulated: bool


class ForecastService:
    def __init__(self, sources: Sequence[WeatherSource]) -> None:
        self._sources = sources

    def covering(
        self, positions: Collection[Coordinate], start: datetime, end: datetime
    ) -> Forecasts:
        """Forecasts for every position, from the first weather source that answers."""
        cells = share_cells(positions)
        wanted = sorted(set(cells.values()))
        # One hour past the end, because rain is stamped at the end of the hour it falls in.
        first, last = _block_start(start), _block_start(end + HOUR) + BLOCK
        for source in self._sources:
            try:
                found = _fetch(source, wanted, first, last)
            except UpstreamError as error:
                logger.warning("%s is unavailable: %s", source.name, error)
                continue
            return Forecasts(
                {position: found[cell] for position, cell in cells.items()},
                source.name,
                source.is_simulated,
            )
        raise UpstreamError("No weather service is available")


def share_cells(positions: Collection[Coordinate]) -> dict[Coordinate, Coordinate]:
    """Assign each position to a grid cell, coarsening the grid until there are few enough cells."""
    for size in CELL_SIZES_DEGREES:
        cells = {
            p: Coordinate(
                round(round(p.lat / size) * size, 2), round(round(p.lon / size) * size, 2)
            )
            for p in positions
        }
        if len(set(cells.values())) <= MAX_PLACES:
            break
    return cells


def _fetch(
    source: WeatherSource, places: Sequence[Coordinate], first: datetime, last: datetime
) -> dict[Coordinate, Forecast]:
    if source.is_simulated:
        return dict(zip(places, source.fetch(places, first, last), strict=True))

    def key(place: Coordinate) -> str:
        return f"wx/{source.name}/{place.lat}/{place.lon}/{first:%m%d%H}/{last:%m%d%H}".replace(
            " ", "-"
        )

    cached: dict[str, Forecast] = cache.get_many([key(place) for place in places])
    found = {place: cached[key(place)] for place in places if key(place) in cached}
    missing = [place for place in places if place not in found]
    if missing:
        fresh = dict(zip(missing, source.fetch(missing, first, last), strict=True))
        cache.set_many({key(place): f for place, f in fresh.items()}, CACHE_SECONDS)
        found |= fresh
    return found


def _block_start(moment: datetime) -> datetime:
    midnight = moment.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    return midnight + (moment - midnight) // BLOCK * BLOCK
