"""What the planner needs from a routing service."""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Protocol

from planner.domain.geo import Coordinate
from planner.domain.routes import Route
from planner.domain.trucks import Truck

KG_PER_LB = 0.45359237
# A typical tractor (about 19,000 lb) with an empty 53-foot trailer (about 15,000 lb).
EMPTY_TRUCK_LB = 34_000
# Most fleets govern their trucks at 65 mph, whatever the posted limit.
_TOP_SPEED_MPH = 65

# "I 80 West", "US 30", "IL 53", and Canada's "401" and "Highway 402".
_HIGHWAY = re.compile(r"^(I|US|[A-Z]{2}) ?-?(\d+[A-Z]?)\b")
_NUMBER_ONLY = re.compile(r"^(?:Highway )?(\d{1,3})$")
# New York gives stretches of road an inventory number, such as "NY 984C". It is on no road sign.
_NOT_ON_SIGNS = re.compile(r"^NY 9\d\d[A-Z]\b")
_MIN_SHARE_TO_NAME = 0.08
_MAX_HIGHWAYS_NAMED = 3


@dataclass(frozen=True, slots=True)
class Waypoint:
    """A place to pass through without stopping, and the direction to pass it in.

    The heading matters. Without it, a router may choose the wrong side of a divided highway and
    then add miles of doubling back.
    """

    position: Coordinate
    heading: float
    main_roads_only: bool


class RoutingService(Protocol):
    name: str
    knows_trucks: bool
    """Whether it keeps trucks off roads they may not use."""

    def alternatives(
        self, origin: Coordinate, destination: Coordinate, truck: Truck
    ) -> list[Route]:
        """The best route first, then whatever alternatives the service offers."""

    def via(
        self, origin: Coordinate, waypoint: Waypoint, destination: Coordinate, truck: Truck
    ) -> Route:
        """The best route that passes through `waypoint`."""


def truck_seconds(miles: float, seconds: float) -> float:
    """The time a router gives for a stretch of road, or longer if a truck cannot go that fast."""
    return max(seconds, miles / _TOP_SPEED_MPH * 3600)


def main_highways(sections: Iterable[tuple[Iterable[str], float]]) -> tuple[str, ...]:
    """Name a route after the highways it spends most of its miles on, in driving order.

    `sections` pairs the names of each stretch of road with its length.
    """
    miles: defaultdict[str, float] = defaultdict(float)
    total = 0.0
    for names, length in sections:
        total += length
        if highway := _best_highway(names):
            miles[highway] += length
    longest = sorted(miles, key=lambda name: -miles[name])[:_MAX_HIGHWAYS_NAMED]
    return tuple(h for h in miles if h in longest and miles[h] >= total * _MIN_SHARE_TO_NAME)


def _best_highway(names: Iterable[str]) -> str | None:
    """Where several numbers share a road, drivers use the interstate's, then the US route's."""
    names = [name.strip() for name in names if not _NOT_ON_SIGNS.match(name)]
    found = [f"{m[1]}-{m[2]}" for name in names if (m := _HIGHWAY.match(name))]
    found += [f"HWY-{m[1]}" for name in names if (m := _NUMBER_ONLY.match(name))]
    return min(found, key=lambda h: (not h.startswith("I-"), not h.startswith("US-")), default=None)
