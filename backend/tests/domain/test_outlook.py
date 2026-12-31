from planner.domain.checkpoints import build_timetable
from planner.domain.outlook import DepartureOption, departure_outlook, safer_departure
from planner.domain.recommendation import Score
from planner.domain.risk import RiskLevel
from planner.domain.schedule import build_schedule
from tests.builders import NOON, forecast, hours, route


def outlook(storm_hours: range):
    trip = route(miles=100, mph=50)
    timetable = build_timetable(trip, build_schedule(trip.drive_seconds, with_rests=True), 25)
    windy = forecast(wind=lambda hour: 48 if hour in storm_hours else 10)
    positions = {c.position: windy for c in timetable.checkpoints}
    return departure_outlook(lambda _: [timetable], positions, NOON, 20_000)


def test_suggests_the_first_departure_that_misses_the_storm():
    options = outlook(storm_hours=range(0, 6))
    better = safer_departure(options)
    assert better is not None
    assert better.score.severe_miles == 0
    assert better.departure == NOON + hours(6)


def test_no_suggestion_when_leaving_now_is_already_safe():
    assert safer_departure(outlook(storm_hours=range(10, 14))) is None


def test_covers_leaving_now_and_each_of_the_next_24_hours():
    departures = [option.departure for option in outlook(storm_hours=range(0))]
    assert departures == [NOON + hours(later) for later in range(25)]


def test_no_suggestion_when_only_the_average_or_the_time_would_improve():
    """Waiting has to avoid danger. It is not worth it for a slightly lower average."""

    def leaving(later: int, high: int, average: float, minutes: int) -> DepartureOption:
        score = Score(
            no_travel_miles=0,
            severe_miles=0,
            high_miles=high,
            average_risk=average,
            travel_minutes=minutes,
        )
        return DepartureOption(NOON + hours(later), 0, score, RiskLevel.HIGH)

    now = leaving(0, high=10, average=0.9, minutes=600)
    assert safer_departure([now, leaving(1, high=10, average=0.1, minutes=500)]) is None
    assert safer_departure([now, leaving(1, high=40, average=1.0, minutes=600)]) is None

    better = leaving(2, high=9, average=1.2, minutes=700)
    assert safer_departure([now, leaving(1, high=40, average=1.0, minutes=600), better]) == better
