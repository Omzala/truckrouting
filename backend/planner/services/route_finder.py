"""Finds three genuinely different ways to make a trip.

Routing services treat alternatives as optional: on many trips they return one or none. When that
happens, this asks for the best route through a point well off to one side, and keeps the answer if
it is different enough to be worth showing.
"""

from __future__ import annotations

import logging
from collections.abc import Iterator, Sequence
from dataclasses import dataclass, replace

from planner.domain.geo import (
    MILES_PER_DEGREE_LAT,
    Coordinate,
    Path,
    bearing_degrees,
    distance_miles,
    travel,
)
from planner.domain.routes import Route
from planner.providers.errors import NoRouteError, UpstreamError
from planner.providers.routing.base import RoutingService, Waypoint

logger = logging.getLogger(__name__)

ROUTES_WANTED = 3
# Two routes that share more than this are one route with a small variation.
MAX_SHARED = 0.8
# Nobody drives twice the time to avoid some wind.
MAX_TIMES_FASTEST = 1.6
MAX_EXTRA_REQUESTS = 4
# How far to the side to look, as a share of the straight-line distance. Nearest first.
SIDE_STEPS = (0.12, 0.2, 0.3)
LONG_TRIP_MILES = 60
# About 50 feet: invisible on the map, and it cuts a route's points by three quarters or more.
SIMPLIFY_MILES = 0.01


@dataclass(frozen=True, slots=True)
class FoundRoutes:
    routes: tuple[Route, ...]
    """Fastest first."""
    source: str


class RouteFinder:
    def __init__(self, services: Sequence[RoutingService]) -> None:
        self._services = services

    def find(self, origin: Coordinate, destination: Coordinate, load_lb: int) -> FoundRoutes:
        """Use the first routing service that answers.

        `NoRouteError` is an answer, so it is not retried elsewhere: if no truck can get there, a
        car route from the backup service would be dangerous advice.
        """
        for service in self._services:
            try:
                routes = _find_with(service, origin, destination, load_lb)
            except UpstreamError:
                logger.warning("%s is unavailable, trying the next routing service", service.name)
            else:
                return FoundRoutes(tuple(map(_lighter, routes)), service.name)
        raise UpstreamError("No routing service is available")


def _lighter(route: Route) -> Route:
    return replace(route, path=route.path.simplified(SIMPLIFY_MILES))


def _find_with(
    service: RoutingService, origin: Coordinate, destination: Coordinate, load_lb: int
) -> tuple[Route, ...]:
    candidates = service.alternatives(origin, destination, load_lb)
    chosen = choose_distinct(candidates)
    requests_left = MAX_EXTRA_REQUESTS
    for waypoint in _side_waypoints(origin, destination):
        if len(chosen) == ROUTES_WANTED or not requests_left:
            break
        if _already_covered(waypoint.position, chosen, distance_miles(origin, destination)):
            continue
        requests_left -= 1
        try:
            candidates.append(service.via(origin, waypoint, destination, load_lb))
        except NoRouteError:
            continue  # the point is in a lake, or across a border
        except UpstreamError:
            break  # two routes now are better than an error
        chosen = choose_distinct(candidates)
    return chosen


def choose_distinct(candidates: Sequence[Route]) -> tuple[Route, ...]:
    """Keep the fastest route, then the next fastest that differ from every one kept so far."""
    by_time = sorted(candidates, key=lambda route: route.drive_seconds)
    limit = by_time[0].drive_seconds * MAX_TIMES_FASTEST
    chosen: list[Route] = []
    for route in by_time:
        if len(chosen) == ROUTES_WANTED or route.drive_seconds > limit:
            break
        if all(shared_share(route.path, kept.path) <= MAX_SHARED for kept in chosen):
            chosen.append(route)
    return tuple(chosen)


def shared_share(path: Path, other: Path) -> float:
    """The share of `path` that runs along `other`, give or take half a mile."""
    tolerance = 0.5 / MILES_PER_DEGREE_LAT

    def square(point: Coordinate) -> tuple[int, int]:
        return round(point.lat / tolerance), round(point.lon / tolerance)

    on_other = {
        (row + r, column + c)
        for row, column in map(square, other.every(0.4))
        for r in (-1, 0, 1)
        for c in (-1, 0, 1)
    }
    samples = path.every(max(path.length / 300, 0.4))
    return sum(square(point) in on_other for point in samples) / len(samples)


def _side_waypoints(origin: Coordinate, destination: Coordinate) -> Iterator[Waypoint]:
    """Points beside the middle of the trip, alternating left and right and moving outwards."""
    direct = distance_miles(origin, destination)
    heading = bearing_degrees(origin, destination)
    middle = travel(origin, heading, direct / 2)
    for step in SIDE_STEPS:
        for side in (-90, 90):
            yield Waypoint(
                position=travel(middle, heading + side, direct * step),
                heading=heading,
                main_roads_only=direct > LONG_TRIP_MILES,
            )


def _already_covered(point: Coordinate, routes: Sequence[Route], direct_miles: float) -> bool:
    """Whether a route already passes so close that going through `point` would repeat it."""
    clearance = direct_miles * 0.06
    return any(
        distance_miles(point, passed) < clearance
        for route in routes
        for passed in route.path.every(max(clearance, 0.5))
    )
