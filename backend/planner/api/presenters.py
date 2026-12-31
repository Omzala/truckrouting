"""Turns domain objects into the JSON the browser reads."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from datetime import UTC, datetime, timedelta
from itertools import pairwise
from typing import Any

from planner.api import corridor_token, route_token
from planner.domain.assessment import CheckpointReport, RouteReport
from planner.domain.corridor import FORECAST_HOURS
from planner.domain.freight import Town
from planner.domain.geo import Path, encode_polyline
from planner.domain.outlook import DepartureOption
from planner.domain.places import PlaceMatch, nearest_town, timezone_at
from planner.domain.recommendation import Score
from planner.domain.risk import (
    LOAD_RULES,
    RAIN_IN_PER_HR,
    SNOW_IN_PER_HR,
    WIND_MPH,
    RiskAssessment,
    RiskLevel,
    wind_starts,
)
from planner.domain.road import RoadCondition
from planner.domain.schedule import HOUR
from planner.domain.stopover import Stopover
from planner.domain.truck_stops import RoadsideStop, last_stops_before
from planner.domain.weather import Weather
from planner.services.freight_watch import FreightOutlook
from planner.services.official_warnings import RouteWarnings
from planner.services.route_finder import FoundRoutes
from planner.services.trip_planner import ROUTE_IDS, CorridorForecast, RoadGuide, TripPlan

GEOMETRY_PRECISION = 5  # about one metre

# Drivers look for parking in the last half hour or so before their hours run out.
PARKING_WITHIN_MILES = 45
PARKING_CHOICES = 3


def routes(found: FoundRoutes) -> dict[str, Any]:
    """Just enough to draw the routes while their weather is being checked."""
    return {
        "routes": [
            {
                "id": ROUTE_IDS[i],
                "highways": route.highways,
                "miles": round(route.miles, 1),
                "geometry": encode_polyline(route.path.points, GEOMETRY_PRECISION),
            }
            for i, route in enumerate(found.routes)
        ]
    }


def trip_plan(plan: TripPlan) -> dict[str, Any]:
    trip = plan.trip
    recommendation = plan.recommendation
    return {
        "departure": _time(trip.departure),
        "origin_timezone": timezone_at(trip.origin),
        "destination_timezone": timezone_at(trip.destination),
        "load_lb": trip.truck.load_lb,
        "height_ft": trip.truck.height_ft,
        "hazmat": trip.truck.hazmat,
        "driven_hours": trip.shift.driven / HOUR,
        "interval_miles": trip.interval_miles,
        "sources": {
            "routing": plan.routing_source,
            "routes_are_for_trucks": plan.routes_are_for_trucks,
            "weather": plan.weather_source,
            "weather_is_simulated": plan.is_simulated,
        },
        # Where each risk level begins for this load. The legend and heatmap are drawn from these.
        "risk_starts": {
            "wind_mph": wind_starts(trip.truck.load_lb),
            "rain_in_per_hr": [t.starts_at for t in RAIN_IN_PER_HR],
            "snow_in_per_hr": [t.starts_at for t in SNOW_IN_PER_HR],
        },
        "recommendation": {
            "route_id": ROUTE_IDS[recommendation.route],
            "is_safe": recommendation.is_safe,
            "comparisons": [
                {"route_id": ROUTE_IDS[c.route], "decided_by": c.decided_by}
                for c in recommendation.comparisons
            ],
        },
        "routes": [
            _route(ROUTE_IDS[i], report, guide, score, trip.departure)
            # No official warning goes with a storm that is made up.
            | {"warnings_token": None if plan.is_simulated else route_token.issue(report)}
            for i, (report, guide, score) in enumerate(
                zip(plan.reports, plan.guides, plan.scores, strict=True)
            )
        ],
        "departure_outlook": [_departure(option) for option in plan.outlook],
        "safer_departure": plan.safer_departure and _departure(plan.safer_departure),
        "stopover": plan.stopover and _stopover(plan.stopover, trip.departure),
        "corridor_token": corridor_token.issue(plan.corridor),
    }


def _route(
    route_id: str, report: RouteReport, guide: RoadGuide, score: Score, departure: datetime
) -> dict[str, Any]:
    timetable = report.timetable
    route, schedule = timetable.route, timetable.schedule
    rest_miles = [route.clock.mile_at(rest.after_driving) for rest in schedule.rests]
    # Give the line a vertex wherever the browser needs to cut it or place something on it.
    path = route.path.with_vertices_at(
        [*timetable.bounds, *(c.mile for c in timetable.checkpoints), *rest_miles]
    )
    return {
        "id": route_id,
        "highways": route.highways,
        "miles": round(route.miles, 1),
        "drive_seconds": round(schedule.drive_seconds),
        "rest_seconds": round(schedule.rest_seconds),
        "travel_seconds": round(schedule.total_seconds),
        "arrival": _time(departure + timedelta(seconds=schedule.total_seconds)),
        "score": score._asdict(),
        "worst": report.exposure.worst.slug,
        "miles_by_level": {
            level.slug: round(report.exposure.miles[level], 1) for level in RiskLevel
        },
        "geometry": encode_polyline(path.points, GEOMETRY_PRECISION),
        "stretches": _stretches(report, path),
        "checkpoints": [
            _checkpoint(checkpoint, condition, path)
            for checkpoint, condition in zip(report.checkpoints, guide.conditions, strict=True)
        ],
        "nights": [{"from_seconds": start, "to_seconds": end} for start, end in guide.nights],
        "rests": [
            {
                "kind": rest.kind,
                "is_planned": rest.is_planned,
                "vertex": path.index_at(mile),
                "mile": round(mile, 1),
                "starts_after_seconds": round(schedule.elapsed(rest.after_driving)),
                "seconds": round(rest.length),
                "near": nearest_town(route.path.at(mile)),
                "parking": _parking(guide.stops, mile),
            }
            for rest, mile in zip(schedule.rests, rest_miles, strict=True)
        ],
    }


def _stretches(report: RouteReport, path: Path) -> list[dict[str, Any]]:
    """The route cut into runs of equal risk, as ranges of vertices in its geometry."""
    runs: list[dict[str, Any]] = []
    bounds = pairwise(report.timetable.bounds)
    for (start, end), checkpoint in zip(bounds, report.checkpoints, strict=True):
        level = checkpoint.risk.level.slug
        if runs and runs[-1]["level"] == level:
            runs[-1] |= {"to_vertex": path.index_at(end), "to_mile": round(end, 1)}
        else:
            runs.append(
                {
                    "level": level,
                    "from_vertex": path.index_at(start),
                    "to_vertex": path.index_at(end),
                    "from_mile": round(start, 1),
                    "to_mile": round(end, 1),
                }
            )
    return runs


def _parking(stops: Sequence[RoadsideStop], mile: float) -> list[dict[str, Any]]:
    """Where to park for a rest that has to begin at `mile`, the last chance first."""
    # A planned stop is at a truck stop itself. Its mile was rounded on the way to the browser.
    found = last_stops_before(stops, mile + 0.1, within=PARKING_WITHIN_MILES, count=PARKING_CHOICES)
    return [_roadside_stop(stop) for stop in found]


def _roadside_stop(roadside: RoadsideStop) -> dict[str, Any]:
    name, kind, position = roadside.stop
    return {
        "name": name,
        "kind": kind,
        "near": nearest_town(position),
        "lat": position.lat,
        "lon": position.lon,
        "mile": round(roadside.mile, 1),
        "miles_off_route": round(roadside.miles_off_route, 1),
    }


def _stopover(stopover: Stopover, departure: datetime) -> dict[str, Any]:
    schedule = stopover.report.timetable.schedule
    return {
        "route_id": ROUTE_IDS[stopover.route],
        "place": _roadside_stop(stopover.place),
        "begins": _time(stopover.begins),
        "timezone": timezone_at(stopover.place.stop.position),
        "hours": stopover.hours,
        "is_night": stopover.is_night,
        "worst": stopover.report.exposure.worst.slug,
        "score": stopover.score._asdict(),
        "travel_seconds": round(schedule.total_seconds),
        "arrival": _time(departure + timedelta(seconds=schedule.total_seconds)),
    }


def _checkpoint(report: CheckpointReport, condition: RoadCondition, path: Path) -> dict[str, Any]:
    checkpoint = report.checkpoint
    elevation = condition.elevation_ft
    return {
        "vertex": path.index_at(checkpoint.mile),
        "mile": round(checkpoint.mile, 1),
        "near": nearest_town(checkpoint.position),
        "eta": _time(report.eta),
        "timezone": timezone_at(checkpoint.position),
        "elapsed_seconds": round(checkpoint.elapsed),
        "weather": _weather(report.weather),
        "risk": _risk(report.risk),
        "heading": round(condition.heading),
        "elevation_ft": None if elevation is None else round(elevation, -1),
        "is_dark": condition.is_dark,
        "advisories": [
            {"hazard": a.hazard, "reading": a.reading, "side": a.side} for a in condition.advisories
        ],
    }


def _weather(weather: Weather) -> dict[str, float | None]:
    visibility = weather.visibility_miles
    return {
        "wind_mph": weather.wind_mph,
        "gust_mph": weather.gust_mph,
        "rain_in_per_hr": weather.rain_in_per_hr,
        "snow_in_per_hr": weather.snow_in_per_hr,
        "temperature_f": weather.temperature_f,
        "wind_from": weather.wind_from,
        "visibility_miles": None if visibility is None else round(visibility, 1),
    }


def _risk(risk: RiskAssessment) -> dict[str, str | bool]:
    return {
        "level": risk.level.slug,
        "wind": risk.wind.slug,
        "rain": risk.rain.slug,
        "snow": risk.snow.slug,
        "load_rule_applied": risk.load_rule_applied,
    }


def _departure(option: DepartureOption) -> dict[str, Any]:
    return {
        "departure": _time(option.departure),
        "route_id": ROUTE_IDS[option.route],
        "worst": option.worst.slug,
        "score": option.score._asdict(),
    }


def corridor_forecast(result: CorridorForecast) -> dict[str, Any]:
    """Every condition for every cell and hour, as whole numbers to keep the download small."""
    grid, start = result.corridor.grid, result.corridor.start
    hours = range(FORECAST_HOURS + 1)
    frames = [[f.at(start + timedelta(hours=h)) for h in hours] for f in result.forecasts]
    knows_direction = all(w.wind_from is not None for cell in frames for w in cell)
    return {
        "start": _time(start),
        "source": result.source,
        "grid": {
            "x": grid.x,
            "y": grid.y,
            "step": grid.step,
            "columns": grid.columns,
            "rows": grid.rows,
            "cells": grid.cells,
            "half_width_miles": round(grid.half_width_miles, 1),
        },
        # values[cell][hour] is the reading multiplied by `scale`.
        "conditions": {
            "wind_mph": _scaled(((w.wind_mph for w in cell) for cell in frames), 10),
            "rain_in_per_hr": _scaled(((w.rain_in_per_hr for w in cell) for cell in frames), 100),
            "snow_in_per_hr": _scaled(((w.snow_in_per_hr for w in cell) for cell in frames), 100),
        },
        # The direction the wind comes from, in steps of ten degrees. Null if nobody knows it.
        "wind_from_tens": [[round((w.wind_from or 0) / 10) % 36 for w in cell] for cell in frames]
        if knows_direction
        else None,
    }


def route_warnings(found: RouteWarnings) -> dict[str, Any]:
    return {
        "source": found.source,
        "warnings": [
            {
                "event": w.warning.event,
                "severity": w.warning.severity,
                "starts": _time(w.warning.starts),
                "ends": _time(w.warning.ends),
                "office": w.warning.office,
                "is_met": w.is_met,
                "from_mile": w.first.mile,
                "to_mile": w.last.mile,
                "near": nearest_town(w.first.position),
                "timezone": timezone_at(w.first.position),
                "passes_at": _time(w.first.eta),
                "lat": w.first.position.lat,
                "lon": w.first.position.lon,
            }
            for w in found.warnings
        ],
    }


def freight_outlook(outlook: FreightOutlook) -> dict[str, Any]:
    return {
        "start": _time(outlook.start),
        "load_lb": outlook.load_lb,
        "source": outlook.source,
        "corridors": [
            {
                "highway": o.corridor.highway,
                "area": o.corridor.area,
                "origin": _town(o.corridor.origin),
                "destination": _town(o.corridor.destination),
                "miles": o.corridor.miles,
                "geometry": encode_polyline(o.corridor.outline.points, GEOMETRY_PRECISION),
                "levels": [level.slug for level in o.levels],
                "worst": {
                    "near": o.worst.town.label,
                    "time": _time(o.worst.moment),
                    "timezone": timezone_at(o.worst.town.position),
                    "weather": _weather(o.worst.weather),
                    "risk": _risk(o.worst.risk),
                },
            }
            for o in outlook.corridors
        ],
    }


def _town(town: Town) -> dict[str, Any]:
    return _place(PlaceMatch(town.label, "", town.position))


def _scaled(cells: Iterable[Iterable[float]], scale: int) -> dict[str, Any]:
    return {"scale": scale, "values": [[round(v * scale) for v in cell] for cell in cells]}


def risk_rules() -> dict[str, Any]:
    """The rules themselves, for the app to explain. The browser never has its own copy."""
    tables = {
        "wind_mph": WIND_MPH,
        "rain_in_per_hr": RAIN_IN_PER_HR,
        "snow_in_per_hr": SNOW_IN_PER_HR,
    }
    return {
        "thresholds": {
            condition: [
                {"level": t.level.slug, "starts_at": t.starts_at, "inclusive": t.inclusive}
                for t in thresholds
            ]
            for condition, thresholds in tables.items()
        },
        "load_rules": [
            {
                "above_lb": rule.above_lb,
                "wind_level": rule.wind_level.slug,
                "becomes": rule.becomes.slug,
            }
            for rule in LOAD_RULES
        ],
    }


def places(matches: Iterable[PlaceMatch]) -> dict[str, Any]:
    return {"places": [_place(match) for match in matches]}


def _place(match: PlaceMatch) -> dict[str, Any]:
    return {
        "label": match.label,
        "detail": match.detail,
        "lat": round(match.position.lat, 5),
        "lon": round(match.position.lon, 5),
        "timezone": timezone_at(match.position),
    }


def _time(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
