"""OSRM, used when Valhalla is down. It routes cars, so truck speed is capped here."""

from __future__ import annotations

from collections.abc import Sequence
from itertools import chain
from typing import Any

from planner.domain.geo import METERS_PER_MILE, Coordinate, Path, decode_polyline
from planner.domain.routes import DriveClock, Route
from planner.providers.errors import NoRouteError, UpstreamError
from planner.providers.http import JsonClient
from planner.providers.routing.base import TOP_SPEED_MPH, Waypoint, main_highways

_SHAPE_PRECISION = 6
_NO_ROUTE_CODES = frozenset({"NoRoute", "NoSegment"})


class Osrm:
    name = "OSRM"

    def __init__(self, client: JsonClient) -> None:
        self._client = client

    def alternatives(
        self, origin: Coordinate, destination: Coordinate, load_lb: int
    ) -> list[Route]:
        return self._routes([origin, destination], {"alternatives": 3})

    def via(
        self, origin: Coordinate, waypoint: Waypoint, destination: Coordinate, load_lb: int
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
        at_top_speed = step["distance"] / METERS_PER_MILE / TOP_SPEED_MPH * 3600
        sections.append((path.mileposts[last_index], max(step["duration"], at_top_speed)))
    return Route(
        path=path,
        clock=DriveClock.from_sections(sections),
        highways=main_highways((s.get("ref", "").split(";"), s["distance"]) for s in steps),
    )
