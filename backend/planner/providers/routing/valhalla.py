"""Valhalla, an open-source router with a truck profile that knows weight and height limits."""

from __future__ import annotations

from collections.abc import Sequence
from itertools import chain, pairwise
from typing import Any

from planner.domain.geo import Coordinate, Path, decode_polyline, distance_miles
from planner.domain.routes import DriveClock, Route
from planner.domain.trucks import Truck
from planner.providers.errors import NoRouteError, UnsupportedError, UpstreamError
from planner.providers.http import JsonClient
from planner.providers.routing.base import (
    EMPTY_TRUCK_LB,
    KG_PER_LB,
    Waypoint,
    main_highways,
    truck_seconds,
)

_SHAPE_PRECISION = 6
_MAX_ALTERNATES = 2
METERS_PER_FOOT = 0.3048

# The public server refuses requests whose stops are more than 1,500 km apart in a straight line.
MAX_MILES = 930

# Valhalla error codes that mean "you can't drive there", as opposed to "I'm broken".
_NO_ROUTE_CODES = frozenset({170, 171, 442})
_TOO_FAR_CODE = 154


class Valhalla:
    name = "Valhalla"
    knows_trucks = True

    def __init__(self, client: JsonClient) -> None:
        self._client = client

    def alternatives(
        self, origin: Coordinate, destination: Coordinate, truck: Truck
    ) -> list[Route]:
        answer = self._ask([_stop(origin), _stop(destination)], truck, _MAX_ALTERNATES)
        trips = [answer["trip"], *(a["trip"] for a in answer.get("alternates", []))]
        return [_parse(trip["legs"]) for trip in trips]

    def via(
        self, origin: Coordinate, waypoint: Waypoint, destination: Coordinate, truck: Truck
    ) -> Route:
        halfway: dict[str, Any] = {
            **_stop(waypoint.position),
            "heading": round(waypoint.heading),
            "heading_tolerance": 80,
        }
        if waypoint.main_roads_only:
            halfway["search_filter"] = {"min_road_class": "primary"}

        stops = [_stop(origin), halfway, _stop(destination)]
        if _straight_miles(stops) <= MAX_MILES:
            halfway["type"] = "through"
            return _parse(self._ask(stops, truck)["trip"]["legs"])
        # Too far for one request, but each half on its own is not.
        halves = [self._ask(half, truck)["trip"] for half in (stops[:2], stops[1:])]
        return _parse([leg for half in halves for leg in half["legs"]])

    def _ask(self, stops: list[dict[str, Any]], truck: Truck, alternates: int = 0) -> Any:
        if _straight_miles(stops) > MAX_MILES:
            raise UnsupportedError("The trip is too long for the public Valhalla server")
        # Not `top_speed`: Valhalla then avoids roads with a higher limit, which sends a truck that
        # is governed at 65 mph down back roads beside an empty interstate.
        costing = {
            "weight": round((EMPTY_TRUCK_LB + truck.load_lb) * KG_PER_LB / 1000, 2),
            "height": round(truck.height_ft * METERS_PER_FOOT, 2),
            "hazmat": truck.hazmat,
        }
        answer = self._client.post(
            "/route",
            {
                "locations": stops,
                "costing": "truck",
                "costing_options": {"truck": costing},
                "alternates": alternates,
                "units": "miles",
                "directions_type": "maneuvers",
            },
        )
        if "trip" in answer:
            return answer
        code = answer.get("error_code")
        if code in _NO_ROUTE_CODES:
            raise NoRouteError(answer.get("error"))
        if code == _TOO_FAR_CODE:
            raise UnsupportedError(answer.get("error"))
        raise UpstreamError(f"Valhalla error {code}")


def _stop(position: Coordinate) -> dict[str, Any]:
    return {"lat": position.lat, "lon": position.lon, "type": "break"}


def _straight_miles(stops: Sequence[dict[str, Any]]) -> float:
    places = [Coordinate(stop["lat"], stop["lon"]) for stop in stops]
    return sum(distance_miles(a, b) for a, b in pairwise(places))


def _parse(legs: Sequence[dict[str, Any]]) -> Route:
    shapes = [decode_polyline(leg["shape"], _SHAPE_PRECISION) for leg in legs]
    path = Path.through(chain.from_iterable(shapes))

    maneuvers = []
    sections = []
    leg_start = 0
    for leg, shape in zip(legs, shapes, strict=True):
        for maneuver in leg["maneuvers"]:
            maneuvers.append(maneuver)
            end = path.mileposts[leg_start + maneuver["end_shape_index"]]
            sections.append((end, truck_seconds(maneuver["length"], maneuver["time"])))
        leg_start += len(shape)
    return Route(
        path=path,
        clock=DriveClock.from_sections(sections),
        highways=main_highways((m.get("street_names", ()), m["length"]) for m in maneuvers),
    )
