"""Would leaving later help?

Every checkpoint already has an hourly forecast, so the whole comparison can be run again for later
departures without asking the weather service for anything more.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

from planner.domain.assessment import assess_route
from planner.domain.checkpoints import Timetable
from planner.domain.geo import Coordinate
from planner.domain.recommendation import Score, recommend, score
from planner.domain.risk import RiskLevel
from planner.domain.weather import Forecast

OUTLOOK_HOURS = 24


@dataclass(frozen=True, slots=True)
class DepartureOption:
    departure: datetime
    route: int
    """The route that would be recommended for this departure."""
    score: Score
    worst: RiskLevel


def departure_outlook(
    timetables_after: Callable[[int], Sequence[Timetable]],
    forecasts: Mapping[Coordinate, Forecast],
    departure: datetime,
    load_lb: int,
) -> list[DepartureOption]:
    """The best route for each hourly departure over the next `OUTLOOK_HOURS` hours.

    `timetables_after` gives the routes' timetables for a driver who waits that many hours first,
    since waiting can use up a shift, or be long enough to start a new one.
    """
    options = []
    for hours_later in range(OUTLOOK_HOURS + 1):
        leaving = departure + timedelta(hours=hours_later)
        reports = [
            assess_route(t, forecasts, leaving, load_lb) for t in timetables_after(hours_later)
        ]
        scores = [score(r) for r in reports]
        best = recommend(scores).route
        options.append(DepartureOption(leaving, best, scores[best], reports[best].exposure.worst))
    return options


def safer_departure(options: Sequence[DepartureOption]) -> DepartureOption | None:
    """The least hazardous later departure, or None if leaving as planned is already as good."""
    safest = min(options, key=lambda option: (option.score.dangerous_miles, option.departure))
    return safest if safest.score.dangerous_miles < options[0].score.dangerous_miles else None
