"""Turns domain objects into the JSON the browser reads."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from itertools import pairwise
from typing import Any

from planner.api import corridor_token
from planner.domain.assessment import CheckpointReport, RouteReport
from planner.domain.corridor import FORECAST_HOURS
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
from planner.domain.weather import Weather
from planner.services.route_finder import FoundRoutes
from planner.services.trip_planner import CorridorForecast, TripPlan

GEOMETRY_PRECISION = 5  # about one metre
ROUTE_IDS = "ABC"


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
        "load_lb": trip.load_lb,
        "interval_miles": trip.interval_miles,
        "sources": {
            "routing": plan.routing_source,
            "routes_are_for_trucks": plan.routes_are_for_trucks,
            "weather": plan.weather_source,
            "weather_is_simulated": plan.is_simulated,
        },
        # Where each risk level begins for this load. The legend and heatmap are drawn from these.
        "risk_starts": {
            "wind_mph": wind_starts(trip.load_lb),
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
            _route(ROUTE_IDS[i], report, score, trip.departure)
            for i, (report, score) in enumerate(zip(plan.reports, plan.scores, strict=True))
        ],
        "departure_outlook": [_departure(option) for option in plan.outlook],
        "safer_departure": plan.safer_departure and _departure(plan.safer_departure),
        "corridor_token": corridor_token.issue(plan.corridor),
    }


def _route(route_id: str, report: RouteReport, score: Score, departure: datetime) -> dict[str, Any]:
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
        "checkpoints": [_checkpoint(c, path) for c in report.checkpoints],
        "rests": [
            {
                "kind": rest.kind,
                "vertex": path.index_at(mile),
                "mile": round(mile, 1),
                "starts_after_seconds": round(schedule.elapsed(rest.after_driving)),
                "seconds": round(rest.length),
                "near": nearest_town(route.path.at(mile)),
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


def _checkpoint(report: CheckpointReport, path: Path) -> dict[str, Any]:
    checkpoint = report.checkpoint
    return {
        "vertex": path.index_at(checkpoint.mile),
        "mile": round(checkpoint.mile, 1),
        "near": nearest_town(checkpoint.position),
        "eta": _time(report.eta),
        "timezone": timezone_at(checkpoint.position),
        "elapsed_seconds": round(checkpoint.elapsed),
        "weather": _weather(report.weather),
        "risk": _risk(report.risk),
    }


def _weather(weather: Weather) -> dict[str, float | None]:
    return {
        "wind_mph": weather.wind_mph,
        "gust_mph": weather.gust_mph,
        "rain_in_per_hr": weather.rain_in_per_hr,
        "snow_in_per_hr": weather.snow_in_per_hr,
        "temperature_f": weather.temperature_f,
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
    }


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
    return {
        "places": [
            {
                "label": match.label,
                "detail": match.detail,
                "lat": round(match.position.lat, 5),
                "lon": round(match.position.lon, 5),
                "timezone": timezone_at(match.position),
            }
            for match in matches
        ]
    }


def _time(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
