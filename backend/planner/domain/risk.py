"""Weather risk rules.

Every threshold and load rule from the brief lives in this file, as data. Nothing else in the
project knows a threshold value: the heatmap colours and the legend are derived from
`wind_starts`, `RAIN_IN_PER_HR` and `SNOW_IN_PER_HR` as well.

Where the brief's table leaves a gap or an overlap, the reading is:

* Wind is listed in whole numbers (25-34, 35-44). Bands are half-open, so 34.9 mph is Moderate and
  35.0 mph is High.
* A value shared by two columns (0.25 in/hr of rain is both Moderate and High) takes the higher one.
* "No Travel" is `>= 55` for wind but `> 1.00` for rain and `> 3.0` for snow, exactly as written.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from enum import IntEnum

from planner.domain.weather import Weather


class RiskLevel(IntEnum):
    """Ordered so that the worse of two levels is simply `max(a, b)`."""

    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def slug(self) -> str:
        return self.name.lower()


@dataclass(frozen=True, slots=True)
class Threshold:
    """The reading at which a risk level begins."""

    level: RiskLevel
    starts_at: float
    inclusive: bool = True

    def reached_by(self, reading: float) -> bool:
        return reading >= self.starts_at if self.inclusive else reading > self.starts_at


@dataclass(frozen=True, slots=True)
class LoadRule:
    """Loads heavier than `above_lb` turn one wind level into a worse one."""

    above_lb: int
    wind_level: RiskLevel
    becomes: RiskLevel


WIND_MPH = (
    Threshold(RiskLevel.MODERATE, 25),
    Threshold(RiskLevel.HIGH, 35),
    Threshold(RiskLevel.SEVERE, 45),
    Threshold(RiskLevel.NO_TRAVEL, 55),
)

RAIN_IN_PER_HR = (
    Threshold(RiskLevel.MODERATE, 0.10),
    Threshold(RiskLevel.HIGH, 0.25),
    Threshold(RiskLevel.SEVERE, 0.50),
    Threshold(RiskLevel.NO_TRAVEL, 1.00, inclusive=False),
)

SNOW_IN_PER_HR = (
    Threshold(RiskLevel.MODERATE, 0.5),
    Threshold(RiskLevel.HIGH, 1.0),
    Threshold(RiskLevel.SEVERE, 2.0),
    Threshold(RiskLevel.NO_TRAVEL, 3.0, inclusive=False),
)

# The brief's third rule, "55 mph and over is No Travel for any load", is already the top wind
# threshold, so only the two rules that depend on weight need an entry here.
LOAD_RULES = (
    LoadRule(above_lb=30_000, wind_level=RiskLevel.SEVERE, becomes=RiskLevel.NO_TRAVEL),
    LoadRule(above_lb=40_000, wind_level=RiskLevel.HIGH, becomes=RiskLevel.SEVERE),
)


@dataclass(frozen=True, slots=True)
class RiskAssessment:
    """The risk at one checkpoint, and what caused it."""

    level: RiskLevel
    wind: RiskLevel
    rain: RiskLevel
    snow: RiskLevel
    load_rule_applied: bool


def assess(weather: Weather, load_lb: int) -> RiskAssessment:
    """Classify the weather at a checkpoint. The worst single condition sets the level."""
    base_wind = classify(weather.wind_mph, WIND_MPH)
    wind = apply_load_rules(base_wind, load_lb)
    rain = classify(weather.rain_in_per_hr, RAIN_IN_PER_HR)
    snow = classify(weather.snow_in_per_hr, SNOW_IN_PER_HR)
    return RiskAssessment(
        level=max(wind, rain, snow),
        wind=wind,
        rain=rain,
        snow=snow,
        load_rule_applied=wind != base_wind,
    )


def classify(reading: float, thresholds: Sequence[Threshold]) -> RiskLevel:
    """Return the highest level whose threshold the reading has reached."""
    reached = (t.level for t in thresholds if t.reached_by(reading))
    return max(reached, default=RiskLevel.LOW)


def apply_load_rules(wind_level: RiskLevel, load_lb: int) -> RiskLevel:
    """Raise a wind level for heavy loads.

    Rules match the level that was *measured*, never one raised by another rule. Otherwise 40 mph
    with 45,000 lb would climb from High to Severe and then on to No Travel.
    """
    for rule in LOAD_RULES:
        if wind_level == rule.wind_level and load_lb > rule.above_lb:
            return rule.becomes
    return wind_level


def wind_starts(load_lb: int) -> tuple[float, float, float, float]:
    """Wind speeds at which Moderate, High, Severe and No Travel begin for this load.

    A load rule has the same effect as moving a threshold: over 40,000 lb, Severe starts at 35 mph
    instead of 45. The heatmap and legend use this so that they always agree with `assess`.
    """
    moderate, high, severe, no_travel = (
        min(t.starts_at for t in WIND_MPH if apply_load_rules(t.level, load_lb) >= level)
        for level in (
            RiskLevel.MODERATE,
            RiskLevel.HIGH,
            RiskLevel.SEVERE,
            RiskLevel.NO_TRAVEL,
        )
    )
    return moderate, high, severe, no_travel
