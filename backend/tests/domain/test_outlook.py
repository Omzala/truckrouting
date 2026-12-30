from planner.domain.checkpoints import build_timetable
from planner.domain.outlook import departure_outlook, safer_departure
from planner.domain.schedule import build_schedule
from tests.builders import NOON, forecast, hours, route


def outlook(storm_hours: range):
    trip = route(miles=100, mph=50)
    timetable = build_timetable(trip, build_schedule(trip.drive_seconds, with_rests=True), 25)
    windy = forecast(wind=lambda hour: 48 if hour in storm_hours else 10)
    positions = {c.position: windy for c in timetable.checkpoints}
    return departure_outlook([timetable], positions, NOON, 20_000)


def test_suggests_the_first_departure_that_misses_the_storm():
    options = outlook(storm_hours=range(0, 6))
    better = safer_departure(options)
    assert better is not None
    assert better.score.severe_miles == 0
    assert better.departure == NOON + hours(6)


def test_no_suggestion_when_leaving_now_is_already_safe():
    assert safer_departure(outlook(storm_hours=range(10, 14))) is None
