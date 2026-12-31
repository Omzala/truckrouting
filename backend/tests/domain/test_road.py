from datetime import UTC, datetime

import pytest

from planner.domain.assessment import assess_route
from planner.domain.checkpoints import build_timetable
from planner.domain.geo import Coordinate, Path, heading_at
from planner.domain.road import nights, road_conditions
from planner.domain.schedule import HOUR, build_schedule
from tests.builders import NEBRASKA, NOON, forecast, route


def test_heading_looks_ahead_and_ignores_a_short_bend():
    corner = Path.through([Coordinate(40, -100), Coordinate(41, -100), Coordinate(41, -98)])
    assert heading_at(corner, 0) == pytest.approx(0)
    assert heading_at(corner, 30) == pytest.approx(0)
    assert heading_at(corner, 120) == pytest.approx(90, abs=1)
    assert heading_at(corner, corner.length) == pytest.approx(90, abs=1)  # not back to 0


def test_heading_of_a_road_shorter_than_it_is_measured_over():
    assert heading_at(Path.through([Coordinate(40, -100), Coordinate(40.01, -100)]), 0.3) == 0


def test_conditions_know_the_road_and_the_light():
    trip = route(miles=100)  # due north from Nebraska, leaving at noon UTC, before dawn there
    timetable = build_timetable(trip, build_schedule(trip.drive_seconds, with_rests=True), 50)
    places = {c.position: forecast(wind=lambda hour: 40) for c in timetable.checkpoints}
    report = assess_route(timetable, places, NOON, 20_000)
    conditions = road_conditions(report, places)
    assert [round(c.heading) for c in conditions] == [0, 0, 0]
    assert [c.is_dark for c in conditions] == [True, True, False]
    assert conditions[0].elevation_ft is None


def test_nights_follow_the_truck_and_go_on_while_it_rests():
    """One day and night in December: dark from about 6 PM to 7:30 AM in western Nebraska."""
    trip = route(miles=60, start=NEBRASKA)
    timetable = build_timetable(trip, build_schedule(trip.drive_seconds, with_rests=True), 25)
    noon_there = datetime(2026, 12, 30, 18, tzinfo=UTC)
    dark = nights(timetable, noon_there, hours=48)
    assert len(dark) == 2  # the truck arrives after an hour, but the nights are still to come
    (start, end), (next_start, _) = dark
    assert 5.5 * HOUR < start < 6.2 * HOUR
    assert 13 * HOUR < end - start < 14 * HOUR
    assert next_start - start == pytest.approx(24 * HOUR, abs=700)


def test_there_may_be_no_night_at_all():
    trip = route(miles=60)
    timetable = build_timetable(trip, build_schedule(trip.drive_seconds, with_rests=True), 25)
    assert nights(timetable, datetime(2026, 12, 30, 18, tzinfo=UTC), hours=4) == []


def test_a_truck_that_leaves_in_the_dark_is_in_it_from_the_start():
    trip = route(miles=60, start=NEBRASKA)
    timetable = build_timetable(trip, build_schedule(trip.drive_seconds, with_rests=True), 25)
    midnight_there = datetime(2026, 12, 30, 6, tzinfo=UTC)
    (first, *_) = nights(timetable, midnight_there, hours=12)
    assert first[0] == 0
    assert 7 * HOUR < first[1] < 8 * HOUR
