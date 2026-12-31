"""Plans a trip: routes, weather on arrival, risk, and which route to take."""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass, replace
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
from planner.domain.road import RoadCondition, nights, road_conditions
from planner.domain.routes import Route
from planner.domain.schedule import (
    HOUR,
    RESTED,
    PlannedStop,
    Schedule,
    Shift,
    build_schedule,
)
from planner.domain.stopover import Stopover, safer_stopover
from planner.domain.truck_stops import RoadsideStop, stops_along
from planner.domain.trucks import Truck
from planner.domain.weather import Forecast
from planner.providers.weather.storm_drill import StormDrill
from planner.services.forecasts import ForecastService
from planner.services.route_finder import FoundRoutes, RouteFinder

ROUTE_CACHE_SECONDS = 6 * 60 * 60
ROUTE_IDS = "ABC"
"""What the routes of a trip are called, in the order that they were found."""


@dataclass(frozen=True, slots=True)
class TripStop:
    """A stop that the driver plans on one of the routes, such as to let a storm pass."""

    route: int
    mile: float
    hours: int


@dataclass(frozen=True, slots=True)
class Trip:
    origin: Coordinate
    destination: Coordinate
    departure: datetime
    truck: Truck
    interval_miles: int
    rest_breaks: bool
    storm_drill: bool
    drill_departure: datetime | None = None
    """The departure that the simulated storm was first placed for, if the driver has changed it."""
    stop: TripStop | None = None
    shift: Shift = RESTED
    """What the driver has done since their last long rest, before this trip."""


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
class RoadGuide:
    """What helps a driver along one route. It has no say in which route is recommended."""

    conditions: list[RoadCondition]
    """One per checkpoint."""
    nights: list[tuple[int, int]]
    stops: list[RoadsideStop]


@dataclass(frozen=True, slots=True)
class TripPlan:
    trip: Trip
    reports: tuple[RouteReport, ...]
    guides: tuple[RoadGuide, ...]
    scores: tuple[Score, ...]
    recommendation: Recommendation
    outlook: list[DepartureOption]
    safer_departure: DepartureOption | None
    stopover: Stopover | None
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
        truck = replace(trip.truck, load_lb=math.ceil(trip.truck.load_lb / 5_000) * 5_000)
        ends = "/".join(f"{x:.4f}" for x in (*trip.origin, *trip.destination))
        key = f"routes/{ends}/{truck.load_lb}/{truck.height_ft}/{truck.hazmat}"
        found: FoundRoutes | None = cache.get(key)
        if found is None:
            found = self._route_finder.find(trip.origin, trip.destination, truck)
            cache.set(key, found, ROUTE_CACHE_SECONDS)
        return found

    def plan(self, trip: Trip) -> TripPlan:
        found = self.routes(trip)
        timetables = [
            build_timetable(route, _schedule(i, route, trip, trip.shift), trip.interval_miles)
            for i, route in enumerate(found.routes)
        ]
        storm = _storm_on(found.routes[0], trip) if trip.storm_drill else None

        longest = max(timetable.schedule.total_seconds for timetable in timetables)
        forecasts = self._weather(storm).covering(
            [c.position for timetable in timetables for c in timetable.checkpoints],
            trip.departure,
            trip.departure + timedelta(seconds=longest, hours=OUTLOOK_HOURS),
        )

        weather, load_lb = forecasts.by_position, trip.truck.load_lb
        reports = tuple(assess_route(t, weather, trip.departure, load_lb) for t in timetables)
        scores = tuple(map(score, reports))

        def timetables_after(hours: int) -> list[Timetable]:
            shift = trip.shift.after_waiting(hours * HOUR)
            if shift == trip.shift:
                return timetables
            return [
                t.with_schedule(_schedule(i, t.route, trip, shift))
                for i, t in enumerate(timetables)
            ]

        outlook = departure_outlook(timetables_after, weather, trip.departure, load_lb)
        return TripPlan(
            trip=trip,
            reports=reports,
            guides=tuple(_guide(report, weather, trip.departure) for report in reports),
            scores=scores,
            recommendation=recommend(scores),
            outlook=outlook,
            safer_departure=safer_departure(outlook),
            stopover=None
            if trip.stop
            else safer_stopover(
                timetables,
                weather,
                trip.departure,
                load_lb,
                with_rests=trip.rest_breaks,
                shift=trip.shift,
            ),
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


def _schedule(index: int, route: Route, trip: Trip, shift: Shift) -> Schedule:
    stop = None
    if trip.stop and trip.stop.route == index:
        stop = PlannedStop(route.clock.seconds_at(trip.stop.mile), trip.stop.hours * HOUR)
    return build_schedule(route.drive_seconds, with_rests=trip.rest_breaks, stop=stop, shift=shift)


def _guide(
    report: RouteReport, weather: Mapping[Coordinate, Forecast], departure: datetime
) -> RoadGuide:
    return RoadGuide(
        conditions=road_conditions(report, weather),
        nights=nights(report.timetable, departure, FORECAST_HOURS),
        stops=stops_along(report.timetable.route.path),
    )


def _storm_on(route: Route, trip: Trip) -> StormDrill:
    """Place a storm so that it meets a truck on this route a little before halfway.

    It stays there when the driver leaves later or plans a stop, because a storm that followed the
    truck could never be avoided. It is never smaller than the gap between two checkpoints, or it
    could slip through.
    """
    schedule = build_schedule(route.drive_seconds, with_rests=trip.rest_breaks)
    driving = route.drive_seconds * 0.45
    departure = trip.drill_departure or trip.departure
    return StormDrill(
        centre=route.path.at(route.clock.mile_at(driving)),
        peak=departure + timedelta(seconds=schedule.elapsed(driving)),
        radius_miles=min(max(route.miles * 0.11, trip.interval_miles), 110.0),
    )
