import pytest

from planner.domain import truck_stops
from planner.domain.geo import Coordinate, Path, distance_miles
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


def test_finds_what_a_slow_search_of_the_whole_country_finds():
    """Every stop within two miles of the road, and where along it, however it is looked up."""
    path = Path.through((OGALLALA, SIDNEY, Coordinate(40.6, -103.2)))
    found = {s.stop: s for s in stops_along(path)}
    everywhere = [stop for square in truck_stops._stops_by_square().values() for stop in square]
    steps = [path.length * step / 1000 for step in range(1001)]
    road = [path.at(mile) for mile in steps]
    expected = 0
    for stop in everywhere:
        if abs(stop.position.lat - 40.9) > 1 or abs(stop.position.lon + 102.5) > 2:
            continue
        away, mile = min(zip((distance_miles(p, stop.position) for p in road), steps, strict=True))
        if away > truck_stops.REACH_MILES + 0.05:
            assert stop not in found
        elif away < truck_stops.REACH_MILES - 0.05 and "bound" not in stop.name:
            expected += 1
            assert found[stop].mile == pytest.approx(mile, abs=0.6)
            assert found[stop].miles_off_route == pytest.approx(away, abs=0.26)  # half a step
    assert expected > 5


@pytest.mark.parametrize(
    ("name", "is_offered"),
    [
        ("I-25 Northbound Rest Area", True),  # the road heads 351 degrees, just west of north
        ("I-25 Southbound Rest Area", False),
        ("I-80 West Truck Plaza", True),  # 81 degrees off: a road that is signed west can do that
        ("I-80 East Truck Plaza", True),  # 99 degrees, which is still not the other way
        ("West Virginia Travel Plaza", True),
    ],
)
def test_a_side_of_the_highway_is_told_by_its_name(monkeypatch, name, is_offered):
    road = Path.through((Coordinate(40, -100), Coordinate(40.5, -100.104)))
    beside_it = road.at(road.length / 2)
    stops = {truck_stops._square(beside_it): [TruckStop(name, StopKind.REST_AREA, beside_it)]}
    monkeypatch.setattr(truck_stops, "_stops_by_square", lambda: stops)
    assert bool(stops_along(road)) is is_offered
