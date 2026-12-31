"""What a place is called, where a named place is, and what its clocks say.

Works from a bundled list of 17,000 towns (see scripts/build_places.py), so naming hundreds of
checkpoints, or searching for a town, costs no network call and cannot fail.
"""

from __future__ import annotations

import csv
import heapq
import math
import unicodedata
from collections import defaultdict
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import NamedTuple

from tzfpy import get_tz

from planner.domain.geo import Coordinate, distance_miles
from planner.domain.regions import region_name

SEARCH_RADIUS_MILES = 50

_TOWNS_FILE = Path(__file__).parent.parent / "data" / "places.csv"

# Spellings that mean the same thing. Applied to what is typed and to the names on the list.
_SAME_WORDS = {"saint": "st", "sainte": "ste", "ft": "fort", "mt": "mount"}


@dataclass(frozen=True, slots=True)
class PlaceMatch:
    """A place that was searched for."""

    label: str
    """What the driver sees once the place is chosen, such as "Springfield, IL"."""
    detail: str
    """Tells apart places with the same label, such as "Sangamon County, United States"."""
    position: Coordinate


class _Town(NamedTuple):
    name: str
    region: str
    position: Coordinate
    population: int

    @property
    def label(self) -> str:
        return f"{self.name}, {self.region}"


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
        (miles - 4 * math.log10(town.population / 1_000), town.label)
        for miles, town in nearby
        if miles <= SEARCH_RADIUS_MILES
    ]
    return min(in_reach)[1] if in_reach else None


def largest_town_near(position: Coordinate, radius_miles: float) -> Coordinate | None:
    """Where the biggest town within reach is. Highways lead to it, whatever is at `position`."""
    in_reach = [
        (town.population, town.position)
        for town in _towns()
        if distance_miles(position, town.position) <= radius_miles
    ]
    return max(in_reach)[1] if in_reach else None


def find_towns(text: str, limit: int) -> list[PlaceMatch]:
    """Towns whose name starts with `text`, the largest first. "Dallas, TX" and "dallas tx" work.

    Mexican towns come last, since few of these trips cross the southern border.
    """
    name, _, region = _letters(text).partition(",")
    if not region:
        # The last word might be a state: "dallas tx". If not, it is part of the name: "la jolla".
        start, _, last = name.rpartition(" ")
        if start and (matches := _starting_with(start, last, limit)) and len(last) == 2:
            return matches
    return _starting_with(name.strip(), region.strip(), limit)


def _starting_with(name: str, region: str, limit: int) -> list[PlaceMatch]:
    if not name:
        return []
    name = _plain(name)
    matches = [
        (plain == name, town.region != "MX", town.population, town)
        for plain, town in _towns_by_name()
        if plain.startswith(name)
        and (
            town.region.lower().startswith(region)
            or _letters(region_name(town.region)).startswith(region)
        )
    ]
    return [
        PlaceMatch(town.label, region_name(town.region), town.position)
        for *_, town in heapq.nlargest(limit, matches)
    ]


def _plain(name: str) -> str:
    """A town's name without accents, full stops or alternative spellings.

    Never for a state: "MT" is Montana there, and not a mount.
    """
    return " ".join(_SAME_WORDS.get(word, word) for word in _letters(name).split())


def _letters(text: str) -> str:
    """Lower case, without accents or full stops, and with single spaces."""
    letters = unicodedata.normalize("NFKD", text.lower().replace(".", ""))
    return " ".join("".join(c for c in letters if not unicodedata.combining(c)).split())


@cache
def _towns() -> list[_Town]:
    with _TOWNS_FILE.open(encoding="utf-8", newline="") as file:
        return [
            _Town(
                row["name"],
                row["region"],
                Coordinate(float(row["lat"]), float(row["lon"])),
                int(row["population"]),
            )
            for row in csv.DictReader(file)
        ]


@cache
def _towns_by_name() -> list[tuple[str, _Town]]:
    return [(_plain(town.name), town) for town in _towns()]


@cache
def _towns_by_degree() -> dict[tuple[int, int], list[_Town]]:
    """Towns grouped into one-degree squares, so a lookup scans nine squares, not the whole list."""
    squares: dict[tuple[int, int], list[_Town]] = defaultdict(list)
    for town in _towns():
        squares[math.floor(town.position.lat), math.floor(town.position.lon)].append(town)
    return squares
