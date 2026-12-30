import math
from dataclasses import replace

import pytest

from planner.domain.corridor import build_corridor, from_mercator, to_mercator
from planner.domain.geo import MILES_PER_DEGREE_LAT, Coordinate, Path, distance_miles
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


def test_the_grid_has_every_cell_near_a_road_and_no_other():
    roads = [
        straight_road(150),
        Path.through([Coordinate(40, -100), Coordinate(40.9, -102.8)]),
    ]
    grid = build_corridor(roads, max_cells=200)
    reach = grid.half_width_miles
    points = [point for road in roads for point in road.every(1)]
    whole = replace(grid, cells=tuple(range(grid.columns * grid.rows)))
    positions = whole.positions()

    for cell, position in zip(whole.cells, positions, strict=True):
        miles = min(distance_miles(position, point) for point in points)
        if abs(miles - reach) > 1:  # right on the edge, either answer is fine
            assert (cell in grid.cells) == (miles < reach)

    # The rectangle itself has to extend past the roads by the same distance on all four sides.
    lats, lons = zip(*points, strict=True)
    first, last = positions[0], positions[-1]
    miles_per_degree_lon = MILES_PER_DEGREE_LAT * math.cos(math.radians(max(lats)))
    for degrees, miles_per_degree in (
        (first.lat - max(lats), MILES_PER_DEGREE_LAT),
        (min(lats) - last.lat, MILES_PER_DEGREE_LAT),
        (min(lons) - first.lon, miles_per_degree_lon),
        (last.lon - max(lons), miles_per_degree_lon),
    ):
        assert reach - 1 < degrees * miles_per_degree < reach * 2


@pytest.mark.parametrize(("trip", "to_each_side"), [(20, 12), (300, 24), (2000, 50)])
def test_long_trips_get_a_wider_corridor_within_limits(trip, to_each_side):
    roads = [straight_road(15), straight_road(trip, Coordinate(20, -100))]  # the longest counts
    grid = build_corridor(roads, max_cells=200)
    assert grid.half_width_miles == pytest.approx(to_each_side, rel=0.001)


@pytest.mark.parametrize("miles", [20, 300, 2800])
def test_never_asks_for_more_points_than_allowed(miles):
    west = straight_road(miles, Coordinate(26, -110))
    east = straight_road(miles, Coordinate(26, -95))
    assert 0 < len(build_corridor([west, east], max_cells=150).cells) <= 150


def test_mercator_round_trip():
    place = Coordinate(41.88, -87.63)
    assert from_mercator(*to_mercator(place)) == pytest.approx(place)
