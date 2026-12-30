import pytest

from planner.domain.assessment import Exposure, RouteReport, assess_route
from planner.domain.checkpoints import build_timetable
from planner.domain.recommendation import Score, recommend, score, whole_miles
from planner.domain.risk import RiskLevel
from planner.domain.schedule import build_schedule
from tests.builders import NOON, forecast, route


def scored(*, no_travel=0, severe=0, high=0, average=0.0, minutes=600):
    """Always by name: built by position, these tests would not notice two fields trading places."""
    return Score(
        no_travel_miles=no_travel,
        severe_miles=severe,
        high_miles=high,
        average_risk=average,
        travel_minutes=minutes,
    )


@pytest.mark.parametrize(
    ("winner", "loser"),
    [
        pytest.param(
            scored(no_travel=0, severe=300), scored(no_travel=5, severe=0), id="no travel first"
        ),
        pytest.param(scored(severe=0, high=90), scored(severe=40, high=0), id="then severe"),
        pytest.param(scored(high=5, average=0.9), scored(high=20, average=0.2), id="then high"),
        pytest.param(
            scored(average=0.3, minutes=900), scored(average=0.8, minutes=600), id="then average"
        ),
        pytest.param(scored(minutes=600), scored(minutes=601), id="then time"),
    ],
)
def test_each_criterion_outranks_all_those_below_it(winner, loser):
    assert recommend([loser, winner]).route == 1
    assert recommend([winner, loser]).route == 0


def test_a_route_is_safe_when_it_avoids_no_travel():
    assert recommend([scored(no_travel=5), scored(severe=300)]).is_safe


def test_warns_when_every_route_crosses_no_travel():
    result = recommend([scored(no_travel=30), scored(no_travel=12, severe=80)])
    assert result.route == 1
    assert not result.is_safe


def test_explains_which_criterion_decided():
    result = recommend(
        [
            scored(high=5, average=0.4, minutes=610),
            scored(severe=62, average=0.9, minutes=540),
            scored(high=5, average=0.4, minutes=655),
        ]
    )
    assert [(c.route, c.decided_by) for c in result.comparisons] == [
        (1, "severe_miles"),
        (2, "travel_minutes"),
    ]


def test_routes_tie_when_the_driver_is_shown_the_same_numbers():
    """12.3 Severe miles must not lose to 12.1 and overrule a difference in travel time."""
    trip = route(miles=100, mph=50)
    timetable = build_timetable(trip, build_schedule(trip.drive_seconds, with_rests=True), 50)

    def shown(moderate: float, severe: float) -> Score:
        miles = (100 - moderate - severe, moderate, 0.0, severe, 0.0)
        return score(RouteReport(timetable, (), Exposure(miles)))

    assert shown(moderate=20.0, severe=12.3) == shown(moderate=20.4, severe=12.1)
    assert shown(moderate=20.0, severe=12.3) == Score(
        no_travel_miles=0, severe_miles=12, high_miles=0, average_risk=0.57, travel_minutes=120
    )


@pytest.mark.parametrize(("miles", "shown"), [(0, 0), (0.2, 1), (12.4, 12), (12.6, 13)])
def test_a_real_hazard_is_never_rounded_to_zero(miles, shown):
    assert whole_miles(miles) == shown


def test_average_risk_is_weighted_by_distance():
    exposure = Exposure.of([(75, RiskLevel.LOW), (25, RiskLevel.HIGH)])
    assert exposure.average == 0.5


def test_the_worst_level_counts_however_short_the_stretch():
    exposure = Exposure.of([(99.8, RiskLevel.LOW), (0.2, RiskLevel.SEVERE)])
    assert exposure.worst == RiskLevel.SEVERE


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
