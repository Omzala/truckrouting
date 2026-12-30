"""The brief's risk table and load rules, checked on both sides of every boundary."""

import pytest

from planner.domain import risk
from planner.domain.risk import RiskLevel, assess, wind_starts
from tests.builders import weather

LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = RiskLevel
LIGHT = 20_000


@pytest.mark.parametrize(
    ("mph", "expected"),
    [
        (0, LOW), (24.9, LOW),
        (25, MODERATE), (34.9, MODERATE),
        (35, HIGH), (44.9, HIGH),
        (45, SEVERE), (54.9, SEVERE),
        (55, NO_TRAVEL), (90, NO_TRAVEL),
    ],
)  # fmt: skip
def test_wind_bands(mph, expected):
    assert assess(weather(wind=mph), LIGHT).level == expected


@pytest.mark.parametrize(
    ("inches", "expected"),
    [
        (0, LOW), (0.09, LOW),
        (0.10, MODERATE), (0.24, MODERATE),
        (0.25, HIGH), (0.49, HIGH),
        (0.50, SEVERE), (1.00, SEVERE),  # "> 1.00" is No Travel, so 1.00 itself is not
        (1.01, NO_TRAVEL),
    ],
)  # fmt: skip
def test_rain_bands(inches, expected):
    assert assess(weather(rain=inches), LIGHT).level == expected


@pytest.mark.parametrize(
    ("inches", "expected"),
    [
        (0, LOW), (0.49, LOW),
        (0.5, MODERATE), (0.99, MODERATE),
        (1.0, HIGH), (1.99, HIGH),
        (2.0, SEVERE), (3.0, SEVERE),  # "> 3.0" is No Travel, so 3.0 itself is not
        (3.01, NO_TRAVEL),
    ],
)  # fmt: skip
def test_snow_bands(inches, expected):
    assert assess(weather(snow=inches), LIGHT).level == expected


@pytest.mark.parametrize(
    ("mph", "load_lb", "expected"),
    [
        # 45-54 mph and over 30,000 lb is No Travel
        (45, 30_000, SEVERE), (45, 30_001, NO_TRAVEL), (54.9, 30_001, NO_TRAVEL),
        # 35-44 mph and over 40,000 lb is Severe, and goes no further than Severe
        (35, 40_000, HIGH), (35, 40_001, SEVERE), (44.9, 40_001, SEVERE), (40, 80_000, SEVERE),
        # 55 mph and over is No Travel for any load
        (55, 1, NO_TRAVEL), (55, 45_000, NO_TRAVEL),
        # weight changes nothing below 35 mph
        (34.9, 80_000, MODERATE), (24.9, 80_000, LOW),
    ],
)  # fmt: skip
def test_load_rules(mph, load_lb, expected):
    assert assess(weather(wind=mph), load_lb).level == expected


def test_load_rules_never_build_on_each_other(monkeypatch):
    """Whatever their order, 40 mph with 45,000 lb is Severe and does not climb on to No Travel."""
    monkeypatch.setattr(risk, "LOAD_RULES", tuple(reversed(risk.LOAD_RULES)))
    assert assess(weather(wind=40), 45_000).level == SEVERE


def test_load_rules_only_affect_wind():
    heavy = assess(weather(rain=0.3, snow=1.2), 45_000)
    assert (heavy.rain, heavy.snow, heavy.level) == (HIGH, HIGH, HIGH)
    assert not heavy.load_rule_applied


def test_worst_condition_sets_the_level():
    result = assess(weather(wind=26, rain=0.6, snow=0.1), LIGHT)
    assert (result.wind, result.rain, result.snow) == (MODERATE, SEVERE, LOW)
    assert result.level == SEVERE


def test_reports_when_the_load_made_it_worse():
    assert assess(weather(wind=38), 42_000).load_rule_applied
    assert not assess(weather(wind=38), 38_000).load_rule_applied


@pytest.mark.parametrize("load_lb", [1, 30_000, 30_001, 40_000, 40_001, 80_000])
def test_wind_starts_agree_with_assess(load_lb):
    """The heatmap colours by `wind_starts`, so it must never disagree with a checkpoint."""
    starts = wind_starts(load_lb)
    for tenths in range(700):
        mph = tenths / 10
        assert assess(weather(wind=mph), load_lb).wind == sum(mph >= s for s in starts)
