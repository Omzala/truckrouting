"""Valhalla, an open-source router with a truck profile that knows weight and height limits."""

from __future__ import annotations

from typing import Any

from planner.domain.geo import METERS_PER_MILE, Coordinate, Path, decode_polyline
from planner.domain.routes import DriveClock, Route
from planner.providers.errors import NoRouteError, UpstreamError
from planner.providers.http import JsonClient
from planner.providers.routing.base import (
    EMPTY_TRUCK_LB,
    KG_PER_LB,
    TOP_SPEED_MPH,
    Waypoint,
    main_highways,
)

_SHAPE_PRECISION = 6
_MAX_ALTERNATES = 2

# Valhalla error codes that mean "you can't drive there", as opposed to "I'm broken".
_NO_ROUTE_CODES = frozenset({154, 170, 171, 442})


class Valhalla:
    name = "Valhalla"

    def __init__(self, client: JsonClient) -> None:
        self._client = client

    def alternatives(
        self, origin: Coordinate, destination: Coordinate, load_lb: int
    ) -> list[Route]:
        answer = self._route([_stop(origin), _stop(destination)], load_lb, _MAX_ALTERNATES)
        return [_parse(answer["trip"]), *(_parse(a["trip"]) for a in answer.get("alternates", []))]

    def via(
        self, origin: Coordinate, waypoint: Waypoint, destination: Coordinate, load_lb: int
    ) -> Route:
        passing: dict[str, Any] = {
            **_stop(waypoint.position),
            "type": "through",
            "heading": round(waypoint.heading),
            "heading_tolerance": 80,
        }
        if waypoint.main_roads_only:
            passing["search_filter"] = {"min_road_class": "trunk"}
        answer = self._route([_stop(origin), passing, _stop(destination)], load_lb, alternates=0)
        return _parse(answer["trip"])

    def _route(self, locations: list[dict[str, Any]], load_lb: int, alternates: int) -> Any:
        truck = {
            "weight": round((EMPTY_TRUCK_LB + load_lb) * KG_PER_LB / 1000, 2),
            "top_speed": round(TOP_SPEED_MPH * METERS_PER_MILE / 1000),
        }
        answer = self._client.post(
            "/route",
            {
                "locations": locations,
                "costing": "truck",
                "costing_options": {"truck": truck},
                "alternates": alternates,
                "units": "miles",
                "directions_type": "maneuvers",
            },
        )
        if "trip" in answer:
            return answer
        if answer.get("error_code") in _NO_ROUTE_CODES:
            raise NoRouteError(answer.get("error"))
        raise UpstreamError(f"Valhalla error {answer.get('error_code')}")


def _stop(position: Coordinate) -> dict[str, Any]:
    return {"lat": position.lat, "lon": position.lon, "type": "break"}


def _parse(trip: dict[str, Any]) -> Route:
    # There is always exactly one leg, because waypoints are passed through and not stopped at.
    (leg,) = trip["legs"]
    path = Path.through(decode_polyline(leg["shape"], _SHAPE_PRECISION))
    maneuvers = leg["maneuvers"]
    return Route(
        path=path,
        clock=DriveClock.from_sections(
            (path.mileposts[m["end_shape_index"]], m["time"]) for m in maneuvers
        ),
        highways=main_highways((m.get("street_names", ()), m["length"]) for m in maneuvers),
    )
