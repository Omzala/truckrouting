import pytest

from planner.domain.schedule import (
    HOUR,
    RESTED,
    PlannedStop,
    Rest,
    RestKind,
    Shift,
    build_schedule,
)


def total_hours(driving: float, with_rests: bool = True) -> float:
    return build_schedule(driving * HOUR, with_rests=with_rests).total_seconds / HOUR


@pytest.mark.parametrize(
    ("driving", "expected"),
    [
        (5, 5),  # short trip, no rest
        (8, 8),  # arrives exactly when the break falls due
        (9, 9.5),  # 30-minute break after 8 hours
        (11, 11.5),  # arrives exactly at the driving limit
        (12, 22.5),  # 10 hours off after 11 hours of driving
        (20, 31),  # second day: another break after 8 more hours
        (23, 44),  # and another night off
    ],
)
def test_rest_is_added_when_the_rules_require_it(driving, expected):
    assert total_hours(driving) == expected


def test_no_rest_is_due_on_arrival():
    assert build_schedule(8 * HOUR, with_rests=True).rests == ()


def test_team_drivers_do_not_stop():
    assert total_hours(30, with_rests=False) == 30


def test_arrival_at_the_rest_point_is_before_the_rest():
    schedule = build_schedule(15 * HOUR, with_rests=True)
    assert [r.kind for r in schedule.rests] == [RestKind.BREAK, RestKind.OFF_DUTY]
    assert schedule.elapsed(11 * HOUR) == 11.5 * HOUR
    assert schedule.elapsed(11.01 * HOUR) == pytest.approx(21.51 * HOUR)


def plan(driving: float, stop: tuple[float, float], with_rests: bool = True) -> list[tuple]:
    """Rests as (kind, hours of driving before it, its hours), for a stop given the same way."""
    planned = PlannedStop(*(hours * HOUR for hours in stop))
    schedule = build_schedule(driving * HOUR, with_rests=with_rests, stop=planned)
    return [(r.kind, r.after_driving / HOUR, r.length / HOUR) for r in schedule.rests]


def test_ten_hours_taken_early_replace_the_night_that_was_due_later():
    """The point of sleeping before a storm: the night moves, and the trip takes no longer."""
    assert plan(17, stop=(6, 10)) == [(RestKind.OFF_DUTY, 6, 10), (RestKind.BREAK, 14, 0.5)]
    assert total_hours(17) == 17 + 0.5 + 10


def test_a_long_enough_wait_counts_as_the_break():
    assert plan(10, stop=(3, 1)) == [(RestKind.WAIT, 3, 1)]


def test_a_night_covers_a_break_that_is_due_at_the_same_place():
    assert plan(12, stop=(3, 1)) == [(RestKind.WAIT, 3, 1), (RestKind.OFF_DUTY, 11, 10)]


def test_waiting_uses_up_the_fourteen_hour_shift():
    """Four hours of waiting leave ten for driving, although the driving limit is eleven."""
    assert plan(12, stop=(4, 4)) == [(RestKind.WAIT, 4, 4), (RestKind.OFF_DUTY, 10, 10)]
    # With no hours left at all, the night begins where the truck is.
    assert plan(12, stop=(7, 8)) == [(RestKind.WAIT, 7, 8), (RestKind.OFF_DUTY, 7, 10)]


def test_a_planned_stop_replaces_a_rest_that_is_due_at_the_same_place():
    assert plan(12, stop=(8, 2)) == [(RestKind.WAIT, 8, 2), (RestKind.OFF_DUTY, 11, 10)]


def test_team_drivers_can_plan_a_stop_too():
    assert plan(30, stop=(5, 3), with_rests=False) == [(RestKind.WAIT, 5, 3)]


def test_a_stop_at_or_after_the_destination_is_left_out():
    assert plan(5, stop=(5, 3)) == []


def test_only_the_drivers_own_stop_is_marked_as_planned():
    schedule = build_schedule(17 * HOUR, with_rests=True, stop=PlannedStop(6 * HOUR, 10 * HOUR))
    assert schedule.rests[0] == Rest(RestKind.OFF_DUTY, 6 * HOUR, 10 * HOUR, is_planned=True)
    assert not schedule.rests[1].is_planned


def test_driving_undoes_elapsed():
    schedule = build_schedule(15 * HOUR, with_rests=True)  # rests after 8 and 11 hours of driving
    for driven in (0, 3, 7.9, 9.5, 12, 15):
        assert schedule.driving(schedule.elapsed(driven * HOUR)) == pytest.approx(driven * HOUR)
    assert schedule.driving(8.2 * HOUR) == 8 * HOUR  # on the break
    assert schedule.driving(20 * HOUR) == 11 * HOUR  # asleep
    assert schedule.driving(99 * HOUR) == 15 * HOUR  # arrived long ago


@pytest.mark.parametrize(
    ("driven", "expected"),
    [
        (0, [("break", 8), ("off_duty", 11)]),
        (6, [("break", 2), ("off_duty", 5), ("break", 13)]),
        (8, [("break", 0), ("off_duty", 3), ("break", 11)]),  # not another mile without a break
        (10, [("off_duty", 1), ("break", 9), ("off_duty", 12)]),  # has had that break already
        (11, [("off_duty", 0), ("break", 8), ("off_duty", 11)]),  # not another mile today
    ],
)
def test_hours_driven_before_the_trip_bring_every_rest_forward(driven, expected):
    schedule = build_schedule(14 * HOUR, with_rests=True, shift=Shift(driven * HOUR))
    assert [(r.kind, r.after_driving / HOUR) for r in schedule.rests] == expected


def test_waiting_before_the_trip_uses_up_a_shift_that_has_begun():
    begun = Shift(5 * HOUR)
    late = build_schedule(9 * HOUR, with_rests=True, shift=begun.after_waiting(6 * HOUR))
    assert late.rests[0] == Rest(RestKind.OFF_DUTY, 3 * HOUR, 10 * HOUR)  # 5 + 6 + 3 is 14
    assert begun.after_waiting(10 * HOUR) == RESTED  # ten hours are a night's rest
    assert RESTED.after_waiting(6 * HOUR) == RESTED  # a shift begins with driving


def test_driving_and_elapsed_are_each_others_opposite():
    schedule = build_schedule(20 * HOUR, with_rests=True)  # rests after 8, 11 and 19 hours
    for driven in (0, 3, 8, 8.5, 11, 14, 19, 20):
        assert schedule.driving(schedule.elapsed(driven * HOUR)) == pytest.approx(driven * HOUR)
    for elapsed, driven in [(8.25, 8), (11.5, 11), (21.4, 11), (21.5, 11), (22, 11.5), (50, 20)]:
        assert schedule.driving(elapsed * HOUR) == pytest.approx(driven * HOUR), elapsed
