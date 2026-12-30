import pytest

from planner.domain.geo import (
    Coordinate,
    Path,
    bearing_degrees,
    decode_polyline,
    distance_miles,
    encode_polyline,
    travel,
)
from tests.builders import straight_road

CHICAGO = Coordinate(41.8781, -87.6298)
DENVER = Coordinate(39.7392, -104.9903)


def test_distance_between_two_cities():
    assert distance_miles(CHICAGO, DENVER) == pytest.approx(918, abs=2)


def test_polyline_matches_the_published_example():
    """https://developers.google.com/maps/documentation/utilities/polylinealgorithm"""
    points = [Coordinate(38.5, -120.2), Coordinate(40.7, -120.95), Coordinate(43.252, -126.453)]
    assert encode_polyline(points, 5) == "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
    assert decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5) == points


def test_travel_goes_the_distance_in_the_direction_asked():
    place = travel(CHICAGO, 270, 100)
    assert distance_miles(CHICAGO, place) == pytest.approx(100)
    assert bearing_degrees(CHICAGO, place) == pytest.approx(270)


def test_position_along_a_path():
    road = straight_road(100)
    assert distance_miles(road.points[0], road.at(37.5)) == pytest.approx(37.5, abs=0.01)
    assert road.at(-5) == road.points[0]
    assert road.at(999) == road.points[-1]


def test_path_can_be_cut_exactly_at_a_mile():
    road = straight_road(100).with_vertices_at([12.34, 50.5])
    assert road.mileposts[road.index_at(12.34)] == 12.34
    assert road.mileposts[road.index_at(50.5)] == 50.5
    assert road.length == straight_road(100).length


def test_simplifying_keeps_corners_and_distances():
    corner = [Coordinate(40, -100 + i / 1000) for i in range(400)]
    corner += [Coordinate(40 + i / 1000, corner[-1].lon) for i in range(1, 400)]
    full = Path.through(corner)
    simple = full.simplified(tolerance_miles=0.01)
    assert len(simple.points) < 10
    assert corner[399] in simple.points
    assert simple.length == full.length


def test_a_path_needs_two_places():
    with pytest.raises(ValueError, match="two different points"):
        Path.through([CHICAGO, CHICAGO])
