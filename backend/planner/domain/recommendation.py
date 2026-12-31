"""Which route to take.

The brief ranks routes on four things, in order: fewest Severe miles, fewest High miles, lowest
average risk, shortest travel time. It does not say what to do with No Travel miles. They are worse
than Severe, so they are compared first. Otherwise a route through a closed-road storm with no
"Severe" miles would beat a merely severe one.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import NamedTuple

from planner.domain.assessment import RouteReport
from planner.domain.risk import RiskLevel


class Score(NamedTuple):
    """What routes are ranked on, most important first. Lower is better.

    Tuples compare from left to right, so the order of these fields *is* the ranking rule.

    Values are rounded to what the driver is shown. Two routes that both read "12 mi Severe" are
    tied and the next criterion decides, instead of 12.3 losing to 12.1 and overruling a two-hour
    difference in travel time.
    """

    no_travel_miles: int
    severe_miles: int
    high_miles: int
    average_risk: float
    travel_minutes: int

    @property
    def dangerous_miles(self) -> tuple[int, int, int]:
        """No Travel, Severe and High miles, for comparing plans on danger alone."""
        return self[:3]


@dataclass(frozen=True, slots=True)
class Comparison:
    """Why the recommended route beat another one."""

    route: int
    decided_by: str | None
    """The first `Score` field on which the two differ. None if they are tied on everything."""


@dataclass(frozen=True, slots=True)
class Recommendation:
    route: int
    is_safe: bool
    """False when even the best route crosses No Travel conditions."""
    comparisons: tuple[Comparison, ...]


def score(report: RouteReport) -> Score:
    miles = report.exposure.miles
    return Score(
        no_travel_miles=whole_miles(miles[RiskLevel.NO_TRAVEL]),
        severe_miles=whole_miles(miles[RiskLevel.SEVERE]),
        high_miles=whole_miles(miles[RiskLevel.HIGH]),
        average_risk=round(report.exposure.average, 2),
        travel_minutes=round(report.travel_seconds / 60),
    )


def whole_miles(miles: float) -> int:
    """Round to whole miles, but never round a real hazard down to nothing."""
    return max(1, round(miles)) if miles > 0 else 0


def recommend(scores: Sequence[Score]) -> Recommendation:
    best = min(range(len(scores)), key=scores.__getitem__)
    return Recommendation(
        route=best,
        is_safe=scores[best].no_travel_miles == 0,
        comparisons=tuple(
            Comparison(other, _deciding_field(scores[best], scores[other]))
            for other in range(len(scores))
            if other != best
        ),
    )


def _deciding_field(best: Score, other: Score) -> str | None:
    pairs = zip(Score._fields, best, other, strict=True)
    return next((field for field, a, b in pairs if a != b), None)
