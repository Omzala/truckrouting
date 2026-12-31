"""OSRM, used when Valhalla is down. It routes cars, and knows nothing of truck restrictions."""

from __future__ import annotations

from collections.abc import Sequence
from itertools import chain
from typing import Any

from planner.domain.geo import METERS_PER_MILE, Coordinate, Path, decode_polyline
from planner.domain.routes import DriveClock, Route
from planner.domain.trucks import Truck
from planner.providers.errors import NoRouteError, UpstreamError
from planner.providers.http import JsonClient
from planner.providers.routing.base import Waypoint, main_highways, truck_seconds

_SHAPE_PRECISION = 6
_NO_ROUTE_CODES = frozenset({"NoRoute", "NoSegment"})


class Osrm:
    name = "OSRM"
    knows_trucks = False

    def __init__(self, client: JsonClient) -> None:
        self._client = client

    def alternatives(
        self, origin: Coordinate, destination: Coordinate, truck: Truck
    ) -> list[Route]:
        return self._routes([origin, destination], {"alternatives": 3})

    def via(
        self, origin: Coordinate, waypoint: Waypoint, destination: Coordinate, truck: Truck
    ) -> Route:
        options = {
            "waypoints": "0;2",  # pass through the middle point without stopping
            "bearings": f";{round(waypoint.heading)},80;",
            "continue_straight": "true",
        }
        return self._routes([origin, waypoint.position, destination], options)[0]

    def _routes(self, stops: Sequence[Coordinate], options: dict[str, Any]) -> list[Route]:
        coordinates = ";".join(f"{s.lon:.6f},{s.lat:.6f}" for s in stops)
        answer = self._client.get(
            f"/route/v1/driving/{coordinates}",
            {"steps": "true", "geometries": "polyline6", "overview": "false", **options},
        )
        code = answer.get("code")
        if code == "Ok":
            return [_parse(route) for route in answer["routes"]]
        if code in _NO_ROUTE_CODES:
            raise NoRouteError(answer.get("message"))
        raise UpstreamError(f"OSRM error {code}")


def _parse(route: dict[str, Any]) -> Route:
    steps = [step for leg in route["legs"] for step in leg["steps"]]
    shapes = [decode_polyline(step["geometry"], _SHAPE_PRECISION) for step in steps]
    path = Path.through(chain.from_iterable(shapes))

    sections = []
    last_index = -1
    for step, shape in zip(steps, shapes, strict=True):
        last_index += len(shape)
        seconds = truck_seconds(step["distance"] / METERS_PER_MILE, step["duration"])
        sections.append((path.mileposts[last_index], seconds))
    return Route(
        path=path,
        clock=DriveClock.from_sections(sections),
        highways=main_highways((s.get("ref", "").split(";"), s["distance"]) for s in steps),
    )
