"""Where a truck can park along a road.

Works from a bundled list of truck stops and rest areas (see scripts/build_truck_stops.py). When a
driver runs out of hours, the question is not where the law says to stop, but where there is room.
"""

from __future__ import annotations

import csv
import math
import re
from collections import defaultdict
from collections.abc import Sequence
from enum import StrEnum
from functools import cache
from pathlib import Path as FilePath
from typing import NamedTuple

from planner.domain.geo import Coordinate, Path, distance_miles, heading_at

# Further than this from the road is a detour.
REACH_MILES = 2.0
# How finely the road is walked when looking for stops beside it.
_STEP_MILES = 0.5
_SQUARES_PER_DEGREE = 20
# Two stops of one chain are never this close to each other.
_SAME_PLACE_MILES = 1.5

# "Westbound", "I-20 West" or "WB", but not "West Virginia". A highway that is signed west can run
# south for a while, so only a road that heads the other way is ruled out.
_DIRECTION = re.compile(
    r"\b(?:I-\d+ )?([NSEW])(?:B|orth|outh|ast|est)(?:bound)?\b(?! (?:Virginia|Carolina|Dakota))",
    re.IGNORECASE,
)
_BEARINGS = {"N": 0, "E": 90, "S": 180, "W": 270}
_SAME_WAY_DEGREES = 100

_STOPS_FILE = FilePath(__file__).parent.parent / "data" / "truck_stops.csv"


class StopKind(StrEnum):
    TRUCK_STOP = "truck_stop"
    REST_AREA = "rest_area"


class TruckStop(NamedTuple):
    name: str
    kind: StopKind
    position: Coordinate


class RoadsideStop(NamedTuple):
    """A truck stop as seen from one route."""

    mile: float
    """Where on the route to leave the road for it."""
    miles_off_route: float
    stop: TruckStop


def stops_along(path: Path) -> list[RoadsideStop]:
    """Every truck stop and rest area close to a road, in driving order.

    Leaves out rest areas that can only be reached from the other side of the highway.
    """
    steps = max(1, math.ceil(path.length / _STEP_MILES))
    nearest: dict[TruckStop, RoadsideStop] = {}
    for step in range(steps + 1):
        mile = path.length * step / steps
        here = path.at(mile)
        for stop in _around(here):
            away = distance_miles(here, stop.position)
            known = nearest.get(stop)
            if away <= REACH_MILES and (known is None or away < known.miles_off_route):
                nearest[stop] = RoadsideStop(mile, away, stop)
    return sorted(s for s in nearest.values() if _is_on_our_side(s, path))


def _is_on_our_side(roadside: RoadsideStop, path: Path) -> bool:
    """False for "I-80 Westbound Rest Area" on the way east."""
    named = _DIRECTION.search(roadside.stop.name)
    if not named:
        return True
    off = abs(heading_at(path, roadside.mile) - _BEARINGS[named[1].upper()]) % 360
    return min(off, 360 - off) <= _SAME_WAY_DEGREES


def last_stops_before(
    stops: Sequence[RoadsideStop], mile: float, *, within: float, count: int
) -> list[RoadsideStop]:
    """The last places to park before `mile`, closest first.

    Never after it: a driver whose hours run out at `mile` may not drive on to a better one. A place
    that the map data has twice, such as a fuel island and its shop, is listed once.
    """
    found: list[RoadsideStop] = []
    for stop in reversed(stops):
        is_in_reach = mile - within <= stop.mile <= mile
        if is_in_reach and not any(_is_same_place(stop, other) for other in found):
            found.append(stop)
    return found[:count]


def _is_same_place(a: RoadsideStop, b: RoadsideStop) -> bool:
    return a.stop.name == b.stop.name and abs(a.mile - b.mile) < _SAME_PLACE_MILES


def _around(place: Coordinate) -> list[TruckStop]:
    row, column = _square(place)
    squares = _stops_by_square()
    return [
        s for r in (-1, 0, 1) for c in (-1, 0, 1) for s in squares.get((row + r, column + c), ())
    ]


def _square(place: Coordinate) -> tuple[int, int]:
    return math.floor(place.lat * _SQUARES_PER_DEGREE), math.floor(place.lon * _SQUARES_PER_DEGREE)


@cache
def _stops_by_square() -> dict[tuple[int, int], list[TruckStop]]:
    squares: dict[tuple[int, int], list[TruckStop]] = defaultdict(list)
    with _STOPS_FILE.open(encoding="utf-8", newline="") as file:
        for row in csv.DictReader(file):
            place = Coordinate(float(row["lat"]), float(row["lon"]))
            squares[_square(place)].append(TruckStop(row["name"], StopKind(row["kind"]), place))
    return dict(squares)
