"""Would stopping on the way help?

Leaving later is one way to miss a storm. The other is to drive up to it and rest. A driver on a
long trip has to take ten hours off somewhere, so taking them earlier, at a truck stop short of the
storm, can let it pass at almost no cost in time.

This tries real truck stops along every route, with waits of different lengths, and keeps the plan
with the fewest dangerous miles.
"""

from __future__ import annotations

import math
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

from planner.domain.assessment import RouteReport, assess_route
from planner.domain.checkpoints import Timetable
from planner.domain.geo import Coordinate
from planner.domain.recommendation import Score, score
from planner.domain.risk import RiskLevel
from planner.domain.schedule import (
    HOUR,
    OFF_DUTY_LENGTH,
    RESTED,
    PlannedStop,
    Shift,
    build_schedule,
)
from planner.domain.truck_stops import RoadsideStop, stops_along
from planner.domain.weather import Forecast, ForecastOutOfRangeError

# Ten hours counts as the night's rest, which a long trip needs anyway.
WAIT_HOURS = (1, 2, 3, 4, 5, 6, 8, 10, 12)
# Neighbouring truck stops give nearly the same answer, so a sample along the road is enough.
_MAX_PLACES = 10
_NOT_WORTH_STOPPING_MILES = 20
_WORTH_CHANGING_PLANS_MINUTES = 15


@dataclass(frozen=True, slots=True)
class Stopover:
    route: int
    place: RoadsideStop
    begins: datetime
    hours: int
    report: RouteReport
    """The whole trip, with this stop in it."""
    score: Score

    @property
    def is_night(self) -> bool:
        return self.hours * HOUR >= OFF_DUTY_LENGTH


def safer_stopover(
    timetables: Sequence[Timetable],
    forecasts: Mapping[Coordinate, Forecast],
    departure: datetime,
    load_lb: int,
    *,
    with_rests: bool,
    shift: Shift = RESTED,
) -> Stopover | None:
    """The stop that avoids most danger, and of those the one that arrives first.

    None unless it beats the recommended route driven without it: by being safer, or by being as
    safe and clearly faster, such as when it saves a long detour around the storm.
    """
    reports = [assess_route(t, forecasts, departure, load_lb) for t in timetables]
    planned = min(score(report) for report in reports)

    options = (
        option
        for route, report in enumerate(reports)
        for option in _stops_on(route, report, forecasts, departure, load_lb, with_rests, shift)
    )
    # A night costs the same time wherever it is taken, so several often arrive first. Of those,
    # take the calmest.
    best = min(
        options,
        key=lambda o: (o.score.dangerous_miles, o.score.travel_minutes, o.score.average_risk),
        default=None,
    )
    if best is None:
        return None
    is_safer = best.score.dangerous_miles < planned.dangerous_miles
    is_as_safe = best.score.dangerous_miles == planned.dangerous_miles
    saves = planned.travel_minutes - best.score.travel_minutes
    return best if is_safer or (is_as_safe and saves >= _WORTH_CHANGING_PLANS_MINUTES) else None


def _stops_on(
    route: int,
    report: RouteReport,
    forecasts: Mapping[Coordinate, Forecast],
    departure: datetime,
    load_lb: int,
    with_rests: bool,
    shift: Shift,
) -> Iterator[Stopover]:
    timetable = report.timetable
    road = timetable.route
    for place in _places_worth_stopping_at(report):
        driving = road.clock.seconds_at(place.mile)
        for hours in WAIT_HOURS:
            stop = PlannedStop(driving, hours * HOUR)
            schedule = build_schedule(
                road.drive_seconds, with_rests=with_rests, stop=stop, shift=shift
            )
            try:
                stopped = assess_route(
                    timetable.with_schedule(schedule), forecasts, departure, load_lb
                )
            except ForecastOutOfRangeError:
                break  # longer waits reach even further ahead
            begins = departure + timedelta(seconds=schedule.elapsed(driving))
            yield Stopover(route, place, begins, hours, stopped, score(stopped))


def _places_worth_stopping_at(report: RouteReport) -> list[RoadsideStop]:
    """Truck stops before the last of the danger, and not in the middle of it."""
    dangerous = [c.checkpoint.mile for c in report.checkpoints if c.risk.level >= RiskLevel.HIGH]
    if not dangerous:
        return []

    def is_calm_at(mile: float) -> bool:
        nearest = min(report.checkpoints, key=lambda c: abs(c.checkpoint.mile - mile))
        return nearest.risk.level < RiskLevel.HIGH

    places = [
        place
        for place in stops_along(report.timetable.route.path)
        if _NOT_WORTH_STOPPING_MILES < place.mile < dangerous[-1] and is_calm_at(place.mile)
    ]
    # Counted from the end, so that the last stop before the danger is always one of them.
    return places[:: -max(1, math.ceil(len(places) / _MAX_PLACES))]
