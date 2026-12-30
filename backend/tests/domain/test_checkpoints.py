import pytest

from planner.domain.checkpoints import build_timetable, checkpoint_miles, stretch_bounds
from planner.domain.routes import DriveClock, Route
from planner.domain.schedule import HOUR, build_schedule
from tests.builders import route, straight_road


@pytest.mark.parametrize(
    ("length", "interval", "expected"),
    [
        (100, 25, (0, 25, 50, 75, 100)),
        (112, 25, (0, 25, 50, 75, 100, 112)),
        (101, 25, (0, 25, 50, 75, 101)),  # mile 100 would only repeat the destination
        (10.5, 10, (0, 10.5)),
        (7, 10, (0, 7)),
        (1, 25, (0, 1)),  # however short the trip, it keeps both ends
        (120, 50, (0, 50, 100, 120)),
    ],
)
def test_checkpoints_every_interval_plus_both_ends(length, interval, expected):
    assert checkpoint_miles(length, interval) == expected


def test_stretches_cover_the_whole_route_once():
    bounds = stretch_bounds((0, 25, 50, 62))
    assert bounds == (0, 12.5, 37.5, 56, 62)


def test_eta_uses_the_speed_of_each_section():
    """50 miles at 25 mph and then 50 at 50 mph: halfway takes 2 of the 3 hours, not 1.5."""
    path = straight_road(100)
    half = path.length / 2
    clock = DriveClock.from_sections([(half, 2 * HOUR), (path.length, 1 * HOUR)])
    timetable = build_timetable(
        Route(path, clock, ()), build_schedule(3 * HOUR, with_rests=False), 50
    )
    assert [round(c.elapsed / HOUR, 2) for c in timetable.checkpoints] == [0, 2, 3]


def test_rest_delays_only_the_checkpoints_after_it():
    trip = route(miles=800, mph=50)  # 16 hours of driving: break at mile 400, night at mile 550
    timetable = build_timetable(trip, build_schedule(trip.drive_seconds, with_rests=True), 50)
    arrival = {round(c.mile): round(c.elapsed / HOUR, 1) for c in timetable.checkpoints}
    assert (arrival[350], arrival[450], arrival[500]) == (7, 9.5, 10.5)
    assert arrival[600] == 12 + 10.5
