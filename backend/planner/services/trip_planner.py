"""Plans a trip: routes, weather on arrival, risk, and which route to take."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta

from django.core.cache import cache

from planner.domain.assessment import RouteReport, assess_route
from planner.domain.checkpoints import Timetable, build_timetable
from planner.domain.corridor import FORECAST_HOURS, CorridorGrid, build_corridor
from planner.domain.geo import Coordinate
from planner.domain.outlook import (
    OUTLOOK_HOURS,
    DepartureOption,
    departure_outlook,
    safer_departure,
)
from planner.domain.recommendation import Recommendation, Score, recommend, score
from planner.domain.schedule import build_schedule
from planner.domain.weather import Forecast
from planner.providers.weather.storm_drill import StormDrill
from planner.services.forecasts import ForecastService
from planner.services.route_finder import FoundRoutes, RouteFinder

ROUTE_CACHE_SECONDS = 6 * 60 * 60


@dataclass(frozen=True, slots=True)
class Trip:
    origin: Coordinate
    destination: Coordinate
    departure: datetime
    load_lb: int
    interval_miles: int
    rest_breaks: bool
    storm_drill: bool


@dataclass(frozen=True, slots=True)
class Corridor:
    """Everything needed to build the heatmap later, in its own request."""

    grid: CorridorGrid
    start: datetime
    storm: StormDrill | None


@dataclass(frozen=True, slots=True)
class CorridorForecast:
    corridor: Corridor
    forecasts: list[Forecast]
    """One per grid cell, in the grid's order."""
    source: str


@dataclass(frozen=True, slots=True)
class TripPlan:
    trip: Trip
    reports: tuple[RouteReport, ...]
    scores: tuple[Score, ...]
    recommendation: Recommendation
    outlook: list[DepartureOption]
    safer_departure: DepartureOption | None
    corridor: Corridor
    routing_source: str
    routes_are_for_trucks: bool
    weather_source: str
    is_simulated: bool


class TripPlanner:
    def __init__(self, route_finder: RouteFinder, forecasts: ForecastService) -> None:
        self._route_finder = route_finder
        self._forecasts = forecasts

    def routes(self, trip: Trip) -> FoundRoutes:
        """The ways to make this trip, before anything is known about the weather.

        Roads change slowly, so trying another departure time or load reuses the routes. Weight is
        rounded up to the next 5,000 lb. Similar loads then share an answer, and no truck is ever
        routed over a bridge that is only good for a lighter one.
        """
        weight_class = math.ceil(trip.load_lb / 5_000) * 5_000
        ends = "/".join(f"{x:.4f}" for x in (*trip.origin, *trip.destination))
        key = f"routes/{ends}/{weight_class}"
        found: FoundRoutes | None = cache.get(key)
        if found is None:
            found = self._route_finder.find(trip.origin, trip.destination, weight_class)
            cache.set(key, found, ROUTE_CACHE_SECONDS)
        return found

    def plan(self, trip: Trip) -> TripPlan:
        found = self.routes(trip)
        timetables = [
            build_timetable(
                route,
                build_schedule(route.drive_seconds, with_rests=trip.rest_breaks),
                trip.interval_miles,
            )
            for route in found.routes
        ]
        storm = _storm_on(timetables[0], trip) if trip.storm_drill else None

        longest = max(timetable.schedule.total_seconds for timetable in timetables)
        forecasts = self._weather(storm).covering(
            [c.position for timetable in timetables for c in timetable.checkpoints],
            trip.departure,
            trip.departure + timedelta(seconds=longest, hours=OUTLOOK_HOURS),
        )

        reports = tuple(
            assess_route(timetable, forecasts.by_position, trip.departure, trip.load_lb)
            for timetable in timetables
        )
        scores = tuple(map(score, reports))
        outlook = departure_outlook(timetables, forecasts.by_position, trip.departure, trip.load_lb)
        return TripPlan(
            trip=trip,
            reports=reports,
            scores=scores,
            recommendation=recommend(scores),
            outlook=outlook,
            safer_departure=safer_departure(outlook),
            corridor=Corridor(
                build_corridor([r.path for r in found.routes], forecasts.source.heatmap_cells),
                trip.departure,
                storm,
            ),
            routing_source=found.source,
            routes_are_for_trucks=found.for_trucks,
            weather_source=forecasts.source.name,
            is_simulated=forecasts.source.is_simulated,
        )

    def corridor_forecast(self, corridor: Corridor) -> CorridorForecast:
        """Weather over the whole corridor, for the hours the forecast slider covers."""
        positions = corridor.grid.positions()
        forecasts = self._weather(corridor.storm).covering(
            positions, corridor.start, corridor.start + timedelta(hours=FORECAST_HOURS)
        )
        return CorridorForecast(
            corridor, [forecasts.by_position[p] for p in positions], forecasts.source.name
        )

    def _weather(self, storm: StormDrill | None) -> ForecastService:
        return ForecastService([storm]) if storm else self._forecasts


def _storm_on(timetable: Timetable, trip: Trip) -> StormDrill:
    """Place a storm so that it meets a truck on this route a little before halfway.

    It is never smaller than the gap between two checkpoints, or it could slip through.
    """
    route = timetable.route
    driving = route.drive_seconds * 0.45
    return StormDrill(
        centre=route.path.at(route.clock.mile_at(driving)),
        peak=trip.departure + timedelta(seconds=timetable.schedule.elapsed(driving)),
        radius_miles=min(max(route.miles * 0.11, trip.interval_miles), 110.0),
    )
