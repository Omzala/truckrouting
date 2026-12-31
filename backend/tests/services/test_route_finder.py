import pytest

from planner.domain.geo import Coordinate, Path
from planner.domain.places import nearest_town
from planner.domain.routes import DriveClock, Route
from planner.domain.trucks import Truck
from planner.providers.errors import NoRouteError, UpstreamError
from planner.services.route_finder import RouteFinder, choose_distinct, shared_share
from tests import fakes

TRUCK = Truck(load_lb=40_000)

CHICAGO = Coordinate(41.88, -87.63)
DENVER = Coordinate(39.74, -104.99)
OMAHA = Coordinate(41.26, -95.94)
KANSAS_CITY = Coordinate(39.10, -94.58)
SIOUX_FALLS = Coordinate(43.55, -96.73)


def drive(*corners: Coordinate, mph: float = 60) -> Route:
    path = Path.through(fakes.road(*corners))
    return Route(path, DriveClock.from_sections([(path.length, path.length / mph * 3600)]), ())


class FakeRouter:
    def __init__(self, alternatives, via=(), *, name="Fake", knows_trucks=True):
        self.name = name
        self.knows_trucks = knows_trucks
        self._alternatives = alternatives
        self._via = iter(via)
        self.waypoints = []

    def alternatives(self, origin, destination, truck):
        if isinstance(self._alternatives, Exception):
            raise self._alternatives
        return list(self._alternatives)

    def via(self, origin, waypoint, destination, truck):
        self.waypoints.append(waypoint)
        answer = next(self._via)
        if isinstance(answer, Exception):
            raise answer
        return answer


CENTRAL = drive(CHICAGO, OMAHA, DENVER)
SOUTH = drive(CHICAGO, KANSAS_CITY, DENVER, mph=58)
NORTH = drive(CHICAGO, SIOUX_FALLS, DENVER, mph=58)


def test_uses_the_services_own_alternatives_when_there_are_three():
    router = FakeRouter([CENTRAL, SOUTH, NORTH])
    found = RouteFinder([router]).find(CHICAGO, DENVER, TRUCK)
    assert len(found.routes) == 3
    assert router.waypoints == []
    assert found.routes[0].miles == pytest.approx(CENTRAL.miles)


def test_looks_to_the_side_when_alternatives_are_missing():
    router = FakeRouter([CENTRAL], via=[NoRouteError(), SOUTH, NORTH])
    found = RouteFinder([router]).find(CHICAGO, DENVER, TRUCK)
    assert len(found.routes) == 3
    assert len(router.waypoints) == 3
    # Always real towns, which highways lead to: Topeka, then Sioux City or Sioux Falls, and so on.
    assert all(nearest_town(w.position) for w in router.waypoints)
    assert all(w.main_roads_only for w in router.waypoints)


def test_repeats_and_absurd_detours_are_not_offered():
    almost_the_same = drive(CHICAGO, Coordinate(41.27, -95.9), DENVER, mph=55)
    via_the_moon = drive(CHICAGO, Coordinate(30.3, -97.7), DENVER, mph=40)
    assert choose_distinct([CENTRAL, almost_the_same, via_the_moon, SOUTH]) == (CENTRAL, SOUTH)


def test_a_small_variation_is_only_used_when_nothing_better_turns_up():
    turn_off = CENTRAL.path.at(CENTRAL.miles * 0.85)
    varied = drive(CHICAGO, OMAHA, turn_off, Coordinate(40.3, -104.0), DENVER, mph=59)
    assert 0.8 < shared_share(varied.path, CENTRAL.path) < 0.95
    options = [CENTRAL, varied, SOUTH]
    assert set(choose_distinct(options)) == {CENTRAL, SOUTH}
    assert set(choose_distinct(options, settle=True)) == {CENTRAL, SOUTH, varied}
    assert set(choose_distinct([*options, NORTH], settle=True)) == {CENTRAL, SOUTH, NORTH}


def test_shared_share_measures_overlap():
    assert shared_share(CENTRAL.path, CENTRAL.path) == 1
    assert shared_share(CENTRAL.path, SOUTH.path) < 0.1


def test_falls_back_to_the_next_service_when_one_is_down():
    down = FakeRouter(UpstreamError())
    backup = FakeRouter([CENTRAL, SOUTH, NORTH], name="Cars", knows_trucks=False)
    found = RouteFinder([down, backup]).find(CHICAGO, DENVER, TRUCK)
    assert len(found.routes) == 3
    assert (found.source, found.for_trucks) == ("Cars", False)


def test_no_truck_route_is_final_and_not_retried_with_a_car_router():
    truck_router = FakeRouter(NoRouteError())
    car_router = FakeRouter([CENTRAL, SOUTH, NORTH])
    with pytest.raises(NoRouteError):
        RouteFinder([truck_router, car_router]).find(CHICAGO, DENVER, TRUCK)


def test_a_failure_while_looking_for_more_keeps_the_routes_already_found():
    router = FakeRouter([CENTRAL, SOUTH], via=[UpstreamError()])
    assert len(RouteFinder([router]).find(CHICAGO, DENVER, TRUCK).routes) == 2
