import pytest

from planner.domain.geo import Coordinate, Path
from planner.domain.truck_stops import (
    RoadsideStop,
    StopKind,
    TruckStop,
    last_stops_before,
    stops_along,
)

OGALLALA = Coordinate(41.115, -101.716)
SIDNEY = Coordinate(41.114, -102.949)


def along_i80(*, west: bool) -> list[str]:
    """Names of the stops on 65 miles of real interstate, in driving order."""
    ends = (OGALLALA, SIDNEY) if west else (SIDNEY, OGALLALA)
    return [s.stop.name for s in stops_along(Path.through(ends))]


def test_finds_real_truck_stops_in_driving_order():
    westbound = along_i80(west=True)
    assert "Sapp Bros. Travel Center" in westbound
    miles = [s.mile for s in stops_along(Path.through((OGALLALA, SIDNEY)))]
    assert miles == sorted(miles)


def test_leaves_out_rest_areas_on_the_other_side_of_the_highway():
    assert "I-80 Westbound Rest Area" in along_i80(west=True)
    assert "I-80 Westbound Rest Area" not in along_i80(west=False)


def test_there_are_none_in_the_middle_of_nowhere():
    assert stops_along(Path.through((Coordinate(41.9, -117.5), Coordinate(42.1, -117.5)))) == []


def stop(mile: float) -> RoadsideStop:
    return RoadsideStop(mile, 0.2, TruckStop(f"Mile {mile}", StopKind.TRUCK_STOP, OGALLALA))


@pytest.mark.parametrize(
    ("limit", "expected"),
    [
        (100, [95, 80]),  # the last chance first, and never past the limit
        (95, [95, 80]),
        (94, [80, 60]),
        (70, [60]),
        (30, []),
    ],
)
def test_offers_the_last_places_to_park_before_the_hours_run_out(limit, expected):
    stops = [stop(mile) for mile in (10, 60, 80, 95, 101)]
    found = last_stops_before(stops, limit, within=40, count=2)
    assert [s.mile for s in found if s.mile != 10] == expected


def test_a_place_that_the_map_has_twice_is_offered_once():
    pilot = TruckStop("Pilot Travel Center", StopKind.TRUCK_STOP, OGALLALA)
    stops = [
        RoadsideStop(40, 0.2, pilot),
        RoadsideStop(80, 0.2, pilot),
        RoadsideStop(80.5, 0.4, pilot),
    ]
    found = last_stops_before(stops, 100, within=70, count=3)
    assert [s.mile for s in found] == [80.5, 40]  # the next one of the chain is another place
