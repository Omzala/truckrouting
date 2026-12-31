"""What a route is like to drive: which way each part of it points, how high it is, and where it
will be dark or call for extra care.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta

from planner.domain.advisories import Advisory, advise
from planner.domain.assessment import RouteReport
from planner.domain.checkpoints import Timetable
from planner.domain.geo import Coordinate, heading_at
from planner.domain.sun import sun_at
from planner.domain.weather import Forecast

_NIGHT_STEP_SECONDS = 600


@dataclass(frozen=True, slots=True)
class RoadCondition:
    """One checkpoint, beyond its risk level."""

    heading: float
    is_dark: bool
    elevation_ft: float | None
    advisories: tuple[Advisory, ...]


def road_conditions(
    report: RouteReport, forecasts: Mapping[Coordinate, Forecast]
) -> list[RoadCondition]:
    path = report.timetable.route.path
    conditions = []
    for checkpoint in report.checkpoints:
        place = checkpoint.checkpoint.position
        heading = heading_at(path, checkpoint.checkpoint.mile)
        sun = sun_at(place, checkpoint.eta)
        conditions.append(
            RoadCondition(
                heading=heading,
                is_dark=sun.is_down,
                elevation_ft=forecasts[place].elevation_ft,
                advisories=advise(checkpoint.weather, heading, sun),
            )
        )
    return conditions


def nights(timetable: Timetable, departure: datetime, hours: int) -> list[tuple[int, int]]:
    """When it is dark around the truck, in seconds after departure.

    Followed for `hours`, or until arrival if that is later. A parked truck sees the sun set too.
    """
    path, clock, schedule = timetable.route.path, timetable.route.clock, timetable.schedule
    last = max(hours * 3600, round(schedule.total_seconds))
    dark: list[tuple[int, int]] = []
    for seconds in range(0, last + 1, _NIGHT_STEP_SECONDS):
        place = path.at(clock.mile_at(schedule.driving(seconds)))
        if not sun_at(place, departure + timedelta(seconds=seconds)).is_down:
            continue
        until = min(seconds + _NIGHT_STEP_SECONDS, last)
        if dark and dark[-1][1] == seconds:
            dark[-1] = (dark[-1][0], until)
        else:
            dark.append((seconds, until))
    return dark
