import pytest

from planner.domain.corridor import build_corridor, from_mercator, to_mercator
from planner.domain.geo import Coordinate, distance_miles
from tests.builders import straight_road


def test_every_cell_is_near_the_route_and_the_whole_route_is_covered():
    road = straight_road(300)
    grid = build_corridor([road], max_cells=200)
    cells = grid.positions()
    route_points = road.every(1)
    for cell in cells:
        assert min(distance_miles(cell, p) for p in route_points) <= grid.half_width_miles * 1.05
    for point in road.every(10):
        assert min(distance_miles(cell, point) for cell in cells) < grid.half_width_miles


@pytest.mark.parametrize("miles", [20, 300, 2800])
def test_never_asks_for_more_points_than_allowed(miles):
    west = straight_road(miles, Coordinate(26, -110))
    east = straight_road(miles, Coordinate(26, -95))
    assert 0 < len(build_corridor([west, east], max_cells=150).cells) <= 150


def test_mercator_round_trip():
    place = Coordinate(41.88, -87.63)
    assert from_mercator(*to_mercator(place)) == pytest.approx(place)
