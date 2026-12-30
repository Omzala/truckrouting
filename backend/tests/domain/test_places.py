import pytest

from planner.domain.geo import Coordinate
from planner.domain.places import nearest_town


@pytest.mark.parametrize(
    ("where", "expected"),
    [
        (Coordinate(41.79, -107.24), "Rawlins, WY"),
        (Coordinate(41.878, -87.63), "Chicago, IL"),
        (Coordinate(43.70, -79.40), "Toronto, ON"),
        (Coordinate(40.0, -60.0), None),  # open ocean
    ],
)
def test_names_a_recognisable_town(where, expected):
    assert nearest_town(where) == expected
