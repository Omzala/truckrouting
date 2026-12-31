"""Finds three genuinely different ways to make a trip.

Routing services treat alternatives as optional: on many trips they return one or none. When that
happens, this asks for the best route through a town well off to one side, and keeps the answer if
it is different enough to be worth showing.

It has to be a town. The router would reach any other point on the map too, but by leaving the
highway for it and coming back the same way.
"""

from __future__ import annotations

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
from planner.domain.places import largest_town_near
from planner.domain.routes import Route
from planner.domain.trucks import Truck
from planner.providers.errors import NoRouteError, UnsupportedError, UpstreamError
from planner.providers.routing.base import RoutingService, Waypoint
from planner.services.fallback import Fallback

ROUTES_WANTED = 3
# Two routes that share more than this are one route with a small variation.
MAX_SHARED = 0.8
# Where the map offers nothing better, a small variation still beats an empty third place.
MAX_SHARED_TO_SETTLE = 0.95
# Nobody drives twice the time to avoid some wind.
MAX_TIMES_FASTEST = 1.6
MAX_EXTRA_REQUESTS = 4
# How far to the side to look, as a share of the straight-line distance. Nearest first.
SIDE_STEPS = (0.12, 0.2, 0.3)
# How far from there the town may be.
TOWN_REACH = 0.08
LONG_TRIP_MILES = 60
# About 50 feet: invisible on the map, and it cuts a route's points by three quarters or more.
SIMPLIFY_MILES = 0.01


@dataclass(frozen=True, slots=True)
class FoundRoutes:
    routes: tuple[Route, ...]
    """Fastest first."""
    source: str
    for_trucks: bool
    """False if the routes came from a service that only knows cars."""


class RouteFinder:
    def __init__(self, services: Sequence[RoutingService]) -> None:
        self._services = Fallback(services)

    def find(self, origin: Coordinate, destination: Coordinate, truck: Truck) -> FoundRoutes:
        """Up to three distinct routes, from the first routing service that answers.

        `NoRouteError` is an answer, so it is not retried elsewhere: if no truck can get there, a
        car route from the backup service would be dangerous advice.
        """
        service, routes = self._services.ask(
            lambda service: _find_with(service, origin, destination, truck)
        )
        return FoundRoutes(tuple(map(_lighter, routes)), service.name, service.knows_trucks)


def _lighter(route: Route) -> Route:
    return replace(route, path=route.path.simplified(SIMPLIFY_MILES))


def _find_with(
    service: RoutingService, origin: Coordinate, destination: Coordinate, truck: Truck
) -> tuple[Route, ...]:
    candidates = service.alternatives(origin, destination, truck)
    chosen = choose_distinct(candidates)
    requests_left = MAX_EXTRA_REQUESTS
    for waypoint in _side_waypoints(origin, destination):
        if len(chosen) == ROUTES_WANTED or not requests_left:
            break
        if _already_covered(waypoint.position, chosen, distance_miles(origin, destination)):
            continue
        requests_left -= 1
        try:
            candidates.append(service.via(origin, waypoint, destination, truck))
        except (NoRouteError, UnsupportedError):
            continue
        except UpstreamError:
            break  # two routes now are better than an error
        chosen = choose_distinct(candidates)
    return choose_distinct(candidates, settle=True)


def choose_distinct(candidates: Sequence[Route], *, settle: bool = False) -> tuple[Route, ...]:
    """Keep the fastest route, then the next fastest that differ from every one kept so far.

    With `settle`, places that are still empty go to routes that differ only a little.
    """
    fastest = min(route.drive_seconds for route in candidates)
    in_time = [r for r in candidates if r.drive_seconds <= fastest * MAX_TIMES_FASTEST]
    in_time.sort(key=lambda route: route.drive_seconds)

    chosen: list[Route] = []
    for max_shared in (MAX_SHARED, MAX_SHARED_TO_SETTLE) if settle else (MAX_SHARED,):
        for route in in_time:
            if len(chosen) < ROUTES_WANTED and all(
                shared_share(route.path, kept.path) <= max_shared for kept in chosen
            ):
                chosen.append(route)
    return tuple(sorted(chosen, key=lambda route: route.drive_seconds))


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
    """Towns beside the middle of the trip, alternating left and right and moving outwards."""
    direct = distance_miles(origin, destination)
    heading = bearing_degrees(origin, destination)
    middle = travel(origin, heading, direct / 2)
    for step in SIDE_STEPS:
        for side in (-90, 90):
            beside = travel(middle, heading + side, direct * step)
            if town := largest_town_near(beside, direct * TOWN_REACH):
                yield Waypoint(town, heading, main_roads_only=direct > LONG_TRIP_MILES)


def _already_covered(point: Coordinate, routes: Sequence[Route], direct_miles: float) -> bool:
    """Whether a route already passes so close that going through `point` would repeat it."""
    clearance = direct_miles * 0.06
    return any(
        distance_miles(point, passed) < clearance
        for route in routes
        for passed in route.path.every(max(clearance, 0.5))
    )
