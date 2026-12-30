"""The grid of forecast points behind the heatmap."""

from __future__ import annotations

import math
from collections.abc import Iterator, Sequence
from dataclasses import dataclass

from planner.domain.geo import EARTH_RADIUS_MILES, Coordinate, Path

# Each cell is one forecast lookup. This keeps the heatmap, plus the checkpoints of a long trip,
# within what the free weather API allows per minute.
MAX_CELLS = 200

FORECAST_HOURS = 48

_WORLD_MILES = 2 * math.pi * EARTH_RADIUS_MILES


@dataclass(frozen=True, slots=True)
class CorridorGrid:
    """A regular grid that keeps only the cells close to a route.

    It is regular in Web Mercator, the projection the map is drawn in, and uses its usual unit
    square: x runs 0 to 1 from west to east and y runs 0 to 1 from north to south. The browser can
    therefore stretch it over the map as a texture, with no reprojection.
    """

    x: float
    y: float
    """Centre of the first (north-west) cell."""
    step: float
    columns: int
    rows: int
    cells: tuple[int, ...]
    """Cells in use, numbered row by row."""
    half_width_miles: float

    def positions(self) -> list[Coordinate]:
        return [
            from_mercator(
                self.x + (cell % self.columns) * self.step,
                self.y + (cell // self.columns) * self.step,
            )
            for cell in self.cells
        ]


def build_corridor(paths: Sequence[Path], max_cells: int = MAX_CELLS) -> CorridorGrid:
    """Cover the land around every route, as finely as `max_cells` allows."""
    longest = max(path.length for path in paths)
    half_width = min(max(longest * 0.08, 12.0), 50.0)
    spacing = half_width / 2
    while True:
        grid = _cover(paths, half_width, spacing)
        if len(grid.cells) <= max_cells:
            return grid
        spacing *= max(1.05, math.sqrt(len(grid.cells) / max_cells))


def _cover(paths: Sequence[Path], half_width: float, spacing: float) -> CorridorGrid:
    samples = [to_mercator(point) for path in paths for point in path.every(spacing / 2)]
    middle = from_mercator(0.5, sum(y for _, y in samples) / len(samples))
    miles_per_unit = _WORLD_MILES * math.cos(math.radians(middle.lat))
    step, reach = spacing / miles_per_unit, half_width / miles_per_unit

    x0 = min(x for x, _ in samples) - reach
    y0 = min(y for _, y in samples) - reach
    columns = math.ceil((max(x for x, _ in samples) + reach - x0) / step) + 1
    rows = math.ceil((max(y for _, y in samples) + reach - y0) / step) + 1

    cells: set[int] = set()
    for x, y in samples:
        for row in _steps_within(y - y0, reach, step):
            for column in _steps_within(x - x0, reach, step):
                if math.hypot(x0 + column * step - x, y0 + row * step - y) <= reach:
                    cells.add(row * columns + column)
    return CorridorGrid(x0, y0, step, columns, rows, tuple(sorted(cells)), half_width)


def _steps_within(centre: float, reach: float, step: float) -> Iterator[int]:
    return iter(range(math.ceil((centre - reach) / step), math.floor((centre + reach) / step) + 1))


def to_mercator(point: Coordinate) -> tuple[float, float]:
    lat = math.radians(point.lat)
    return (point.lon + 180) / 360, (1 - math.asinh(math.tan(lat)) / math.pi) / 2


def from_mercator(x: float, y: float) -> Coordinate:
    lat = math.atan(math.sinh(math.pi * (1 - 2 * y)))
    return Coordinate(math.degrees(lat), x * 360 - 180)
