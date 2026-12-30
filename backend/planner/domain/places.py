"""What a place is called, and what its clocks say."""

from __future__ import annotations

import csv
import math
from collections import defaultdict
from functools import cache
from pathlib import Path
from typing import NamedTuple

from tzfpy import get_tz

from planner.domain.geo import Coordinate, distance_miles

SEARCH_RADIUS_MILES = 50

_TOWNS_FILE = Path(__file__).parent.parent / "data" / "places.csv"  # see scripts/build_places.py


class Town(NamedTuple):
    label: str
    position: Coordinate
    pull: float
    """How many miles further away this town may be and still be the better name."""


def timezone_at(position: Coordinate) -> str:
    """IANA time zone name, such as "America/Denver"."""
    return get_tz(position.lon, position.lat) or "UTC"


def nearest_town(position: Coordinate) -> str | None:
    """The best-known town nearby, such as "Des Moines, IA".

    The nearest town is often a suburb nobody has heard of, so larger places get a head start: a
    city of a million counts as 12 miles closer than it is.
    """
    towns = _towns_by_degree()
    row, column = math.floor(position.lat), math.floor(position.lon)
    nearby = (
        (distance_miles(position, town.position), town)
        for r in range(row - 1, row + 2)
        for c in range(column - 1, column + 2)
        for town in towns.get((r, c), ())
    )
    in_reach = [
        (miles - town.pull, town.label) for miles, town in nearby if miles <= SEARCH_RADIUS_MILES
    ]
    return min(in_reach)[1] if in_reach else None


@cache
def _towns_by_degree() -> dict[tuple[int, int], list[Town]]:
    """Towns grouped into one-degree squares, so a lookup scans nine squares, not 20,000 rows."""
    squares: dict[tuple[int, int], list[Town]] = defaultdict(list)
    with _TOWNS_FILE.open(encoding="utf-8", newline="") as file:
        for row in csv.DictReader(file):
            position = Coordinate(float(row["lat"]), float(row["lon"]))
            pull = 4 * math.log10(int(row["population"]) / 1_000)
            town = Town(f"{row['name']}, {row['region']}", position, pull)
            squares[math.floor(position.lat), math.floor(position.lon)].append(town)
    return squares
