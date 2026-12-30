from planner.domain.routes import DriveClock


def test_each_section_keeps_its_own_speed():
    """10 miles at 60 mph, 20 miles at 30 mph, 30 miles at 60 mph."""
    clock = DriveClock.from_sections([(10, 600), (30, 2400), (60, 1800)])
    for mile, seconds in ((5, 300), (15, 1200), (25, 2400), (45, 3900)):
        assert clock.seconds_at(mile) == seconds
        assert clock.mile_at(seconds) == mile


def test_time_spent_standing_still_counts():
    """Routing services give a junction a duration but no length."""
    clock = DriveClock.from_sections([(10, 600), (10, 60), (20, 600)])
    assert clock.total_seconds == 1260
    assert clock.seconds_at(10) == 660
    assert clock.mile_at(660) == 10
    assert (clock.seconds_at(-1), clock.seconds_at(99)) == (0, 1260)
