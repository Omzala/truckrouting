"""Would leaving later help?

Every checkpoint already has an hourly forecast, so the whole comparison can be run again for later
departures without asking the weather service for anything more.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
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

    @property
    def hazard_miles(self) -> tuple[int, int, int]:
        """No Travel, Severe and High miles, for comparing departures on danger alone."""
        return self.score[:3]


def departure_outlook(
    timetables: Sequence[Timetable],
    forecasts: Mapping[Coordinate, Forecast],
    departure: datetime,
    load_lb: int,
) -> list[DepartureOption]:
    """The best route for each hourly departure over the next `OUTLOOK_HOURS` hours."""
    options = []
    for hours_later in range(OUTLOOK_HOURS + 1):
        leaving = departure + timedelta(hours=hours_later)
        reports = [assess_route(t, forecasts, leaving, load_lb) for t in timetables]
        scores = [score(r) for r in reports]
        best = recommend(scores).route
        options.append(DepartureOption(leaving, best, scores[best], reports[best].exposure.worst))
    return options


def safer_departure(options: Sequence[DepartureOption]) -> DepartureOption | None:
    """The least hazardous later departure, or None if leaving as planned is already as good."""
    safest = min(options, key=lambda option: (option.hazard_miles, option.departure))
    return safest if safest.hazard_miles < options[0].hazard_miles else None
