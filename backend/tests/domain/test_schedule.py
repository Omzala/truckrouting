import pytest

from planner.domain.schedule import HOUR, RestKind, build_schedule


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
