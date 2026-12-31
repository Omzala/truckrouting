import pytest

from planner.domain.geo import Coordinate
from planner.domain.places import find_towns, largest_town_near, nearest_town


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


@pytest.mark.parametrize(
    ("typed", "expected"),
    [
        ("dallas", "Dallas, TX"),  # the largest of several
        ("Dallas, GA", "Dallas, GA"),
        ("dallas ga", "Dallas, GA"),
        ("dallas, geor", "Dallas, GA"),
        ("la jolla", "La Jolla, CA"),  # "la" is not Louisiana here
        ("st louis", "St. Louis, MO"),
        ("Saint Louis, MO", "St. Louis, MO"),
        ("ft. worth", "Fort Worth, TX"),
        ("Billings, MT", "Billings, MT"),  # "mt" is a state here
        ("billings mt", "Billings, MT"),
        ("mt vernon, il", "Mount Vernon, IL"),  # and a mount here
        ("quebec", "Québec, QC"),
        ("nogales", "Nogales, AZ"),  # not its much larger neighbour in Mexico
    ],
)
def test_finds_towns_the_way_drivers_type_them(typed, expected):
    assert find_towns(typed, limit=5)[0].label == expected


def test_finds_nothing_for_an_address():
    assert find_towns("233 South Wacker Drive", limit=5) == []
    assert find_towns(", TX", limit=5) == []


def test_largest_town_near_a_point_in_the_fields():
    between_towns = Coordinate(39.5, -96.3)
    town = largest_town_near(between_towns, radius_miles=70)
    assert town is not None
    assert nearest_town(town) == "Topeka, KS"
    assert largest_town_near(Coordinate(40, -60), radius_miles=70) is None  # open ocean
