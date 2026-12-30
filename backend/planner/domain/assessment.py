"""Risk along a whole route: the weather at each checkpoint, at the time the truck gets there."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from itertools import pairwise

from planner.domain.checkpoints import Checkpoint, Timetable
from planner.domain.geo import Coordinate
from planner.domain.risk import RiskAssessment, RiskLevel, assess
from planner.domain.weather import Forecast, Weather


@dataclass(frozen=True, slots=True)
class CheckpointReport:
    checkpoint: Checkpoint
    eta: datetime
    weather: Weather
    risk: RiskAssessment


@dataclass(frozen=True, slots=True)
class Exposure:
    """How many miles of a route fall at each risk level."""

    miles: tuple[float, ...]
    """Indexed by `RiskLevel`."""

    @classmethod
    def of(cls, stretches: Iterable[tuple[float, RiskLevel]]) -> Exposure:
        miles = [0.0] * len(RiskLevel)
        for length, level in stretches:
            miles[level] += length
        return cls(tuple(miles))

    @property
    def average(self) -> float:
        """Mean risk per mile, from 0 (all Low) to 4 (all No Travel)."""
        return sum(level * miles for level, miles in enumerate(self.miles)) / sum(self.miles)

    @property
    def worst(self) -> RiskLevel:
        return max(level for level in RiskLevel if self.miles[level] > 0)


@dataclass(frozen=True, slots=True)
class RouteReport:
    timetable: Timetable
    checkpoints: tuple[CheckpointReport, ...]
    exposure: Exposure

    @property
    def travel_seconds(self) -> float:
        return self.timetable.schedule.total_seconds


def assess_route(
    timetable: Timetable,
    forecasts: Mapping[Coordinate, Forecast],
    departure: datetime,
    load_lb: int,
) -> RouteReport:
    """Check the weather at every checkpoint for the moment the truck arrives there."""
    reports = []
    for checkpoint in timetable.checkpoints:
        eta = departure + timedelta(seconds=checkpoint.elapsed)
        weather = forecasts[checkpoint.position].at(eta)
        reports.append(CheckpointReport(checkpoint, eta, weather, assess(weather, load_lb)))

    lengths = (end - start for start, end in pairwise(timetable.bounds))
    exposure = Exposure.of(zip(lengths, (r.risk.level for r in reports), strict=True))
    return RouteReport(timetable, tuple(reports), exposure)
