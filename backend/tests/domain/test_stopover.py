import pytest

from planner.domain import stopover
from planner.domain.checkpoints import Timetable, build_timetable
from planner.domain.geo import Coordinate
from planner.domain.schedule import RestKind, build_schedule
from planner.domain.stopover import safer_stopover
from planner.domain.truck_stops import RoadsideStop, StopKind, TruckStop
from tests.builders import NEBRASKA, NOON, forecast, hours, route

MPH = 60
CALM = forecast(hours=120)


@pytest.fixture
def truck_stops(monkeypatch):
    """A truck stop every 50 miles, on any road."""

    def every_50_miles(path):
        return [
            RoadsideStop(mile, 0.1, TruckStop(f"Mile {mile}", StopKind.TRUCK_STOP, path.at(mile)))
            for mile in range(50, int(path.length), 50)
        ]

    monkeypatch.setattr(stopover, "stops_along", every_50_miles)


def road(miles: float, start: Coordinate = NEBRASKA) -> Timetable:
    trip = route(miles, MPH, start)
    return build_timetable(trip, build_schedule(trip.drive_seconds, with_rests=True), 25)


def storm_at(timetable: Timetable, miles: range, during: range) -> dict:
    """48 mph, which is Severe, on part of a road and for some of the time."""
    storm = forecast(hours=120, wind=lambda hour: 48 if hour in during else 10)
    return {
        c.position: storm if miles.start <= c.mile <= miles.stop else CALM
        for c in timetable.checkpoints
    }


def test_moves_the_night_ahead_of_a_storm_at_no_cost_in_time(truck_stops):
    """1,000 miles need a night anyway. Taken before mile 400, it lets the storm there pass."""
    trip = road(1_000)
    weather = storm_at(trip, miles=range(400, 500), during=range(5, 14))
    best = safer_stopover([trip], weather, NOON, 20_000, with_rests=True)
    assert best is not None
    assert best.is_night
    assert 200 <= best.place.mile < 400
    assert best.score.dangerous_miles == (0, 0, 0)
    assert best.report.travel_seconds == trip.schedule.total_seconds
    assert best.begins == NOON + hours(best.place.mile / MPH)


def test_a_short_wait_is_enough_for_a_storm_that_is_nearly_over(truck_stops):
    trip = road(300)
    weather = storm_at(trip, miles=range(150, 300), during=range(0, 5))
    best = safer_stopover([trip], weather, NOON, 20_000, with_rests=True)
    assert best is not None
    # It would reach mile 150 after 2.5 hours. The wind drops below 35 mph after 4.4.
    assert best.hours == 2
    assert best.report.timetable.schedule.rests[0].kind is RestKind.WAIT


def test_prefers_waiting_out_a_storm_over_a_long_detour(truck_stops):
    """The detour is as safe, but the direct road with a stop gets there hours earlier."""
    direct, detour = road(300), road(700, start=Coordinate(40, -90))
    calm_detour = {c.position: CALM for c in detour.checkpoints}
    weather = storm_at(direct, miles=range(150, 300), during=range(0, 5)) | calm_detour
    best = safer_stopover([direct, detour], weather, NOON, 20_000, with_rests=True)
    assert best is not None
    assert best.route == 0
    assert best.report.travel_seconds < detour.schedule.total_seconds


def test_says_nothing_when_stopping_would_not_help(truck_stops):
    trip = road(300)
    calm = {c.position: CALM for c in trip.checkpoints}
    assert safer_stopover([trip], calm, NOON, 20_000, with_rests=True) is None

    endless = storm_at(trip, miles=range(150, 300), during=range(0, 120))
    assert safer_stopover([trip], endless, NOON, 20_000, with_rests=True) is None


def test_never_stops_in_the_storm_itself(truck_stops):
    trip = road(500)
    weather = storm_at(trip, miles=range(100, 300), during=range(0, 9))
    best = safer_stopover([trip], weather, NOON, 20_000, with_rests=True)
    assert best is not None
    assert best.place.mile < 100


@pytest.mark.parametrize(("detour_miles", "is_worth_it"), [(430, False), (440, True)])
def test_a_little_faster_is_no_reason_to_change_plans(truck_stops, detour_miles, is_worth_it):
    """Both ways are calm. With its stop, the direct road takes 7 hours: 10 or 20 minutes less."""
    direct, detour = road(300), road(detour_miles, start=Coordinate(40, -90))
    calm_detour = {c.position: CALM for c in detour.checkpoints}
    weather = storm_at(direct, miles=range(150, 300), during=range(0, 5)) | calm_detour
    best = safer_stopover([direct, detour], weather, NOON, 20_000, with_rests=True)
    assert (best is not None) is is_worth_it
