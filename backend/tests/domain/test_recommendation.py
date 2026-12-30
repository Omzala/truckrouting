import pytest

from planner.domain.assessment import Exposure, assess_route
from planner.domain.checkpoints import build_timetable
from planner.domain.recommendation import Score, recommend, whole_miles
from planner.domain.risk import RiskLevel
from planner.domain.schedule import build_schedule
from tests.builders import NOON, forecast, route


def test_each_criterion_only_matters_when_the_ones_above_are_tied():
    fastest = Score(0, 40, 10, 0.9, 600)
    fewest_severe = Score(0, 0, 90, 1.2, 700)
    assert recommend([fastest, fewest_severe]).route == 1

    fewer_high = Score(0, 0, 20, 0.8, 900)
    assert recommend([fewest_severe, fewer_high]).route == 1

    calmer_on_average = Score(0, 0, 20, 0.3, 950)
    assert recommend([fewer_high, calmer_on_average]).route == 1

    quicker = Score(0, 0, 20, 0.3, 940)
    assert recommend([calmer_on_average, quicker]).route == 1


def test_no_travel_is_worse_than_any_amount_of_severe():
    closed_road = Score(5, 0, 0, 0.1, 500)
    severe = Score(0, 300, 0, 2.0, 900)
    result = recommend([closed_road, severe])
    assert result.route == 1
    assert result.is_safe


def test_warns_when_every_route_crosses_no_travel():
    result = recommend([Score(30, 0, 0, 1, 500), Score(12, 80, 0, 2, 700)])
    assert result.route == 1
    assert not result.is_safe


def test_explains_which_criterion_decided():
    result = recommend(
        [Score(0, 0, 5, 0.4, 610), Score(0, 62, 0, 0.9, 540), Score(0, 0, 5, 0.4, 655)]
    )
    assert [(c.route, c.decided_by) for c in result.comparisons] == [
        (1, "severe_miles"),
        (2, "travel_minutes"),
    ]


@pytest.mark.parametrize(("miles", "shown"), [(0, 0), (0.2, 1), (12.4, 12), (12.6, 13)])
def test_a_real_hazard_is_never_rounded_to_zero(miles, shown):
    assert whole_miles(miles) == shown


def test_average_risk_is_weighted_by_distance():
    exposure = Exposure.of([(75, RiskLevel.LOW), (25, RiskLevel.HIGH)])
    assert exposure.average == 0.5
    assert exposure.worst == RiskLevel.HIGH


def test_weather_is_read_at_arrival_not_departure():
    """A storm that hits every checkpoint at hour 2 only catches the truck where it is by then."""
    trip = route(miles=200, mph=50)
    timetable = build_timetable(trip, build_schedule(trip.drive_seconds, with_rests=True), 50)
    storm = forecast(snow=lambda hour: 2.5 if hour == 3 else 0)  # falls between hours 2 and 3
    report = assess_route(
        timetable, {c.position: storm for c in timetable.checkpoints}, NOON, 20_000
    )
    assert [c.risk.level.slug for c in report.checkpoints] == ["low", "low", "severe", "low", "low"]
    assert report.exposure.miles[RiskLevel.SEVERE] == pytest.approx(50, abs=0.1)
