from dataclasses import replace

import pytest

from planner.domain.advisories import Advisory, Hazard, Side, advise
from planner.domain.sun import Sun
from planner.domain.weather import Weather

NORTH, EAST, SOUTH, WEST = 0, 90, 180, 270
HIGH_SUN = Sun(azimuth=180, elevation=40)
CALM = Weather(
    wind_mph=10,
    gust_mph=15,
    rain_in_per_hr=0,
    snow_in_per_hr=0,
    temperature_f=50,
    wind_from=WEST,
    visibility_miles=10,
    cloud_percent=20,
)


def hazards(sun: Sun = HIGH_SUN, heading: float = NORTH, **changes) -> list[Hazard]:
    return [a.hazard for a in advise(replace(CALM, **changes), heading, sun)]


def test_nothing_to_say_about_a_calm_clear_day():
    assert hazards() == []


@pytest.mark.parametrize(
    ("heading", "expected"),
    [
        (NORTH, [Advisory(Hazard.CROSSWIND, 50, Side.LEFT)]),
        (SOUTH, [Advisory(Hazard.CROSSWIND, 50, Side.RIGHT)]),
        (45, [Advisory(Hazard.CROSSWIND, 35, Side.LEFT)]),  # 50 mph at an angle: 35 from the side
        (WEST, []),  # the same gusts, straight ahead
        (EAST, []),  # and from behind
    ],
)
def test_the_same_west_wind_matters_only_on_a_road_across_it(heading, expected):
    windy = replace(CALM, gust_mph=50)
    assert advise(windy, heading, HIGH_SUN) == tuple(expected)


def test_crosswind_uses_the_wind_where_gusts_are_unknown():
    assert hazards(wind_mph=36, gust_mph=None) == [Hazard.CROSSWIND]
    assert hazards(wind_mph=36, gust_mph=None, wind_from=None) == []


def test_rain_is_ice_only_near_freezing():
    assert hazards(rain_in_per_hr=0.01, temperature_f=34) == [Hazard.ICE]
    assert hazards(rain_in_per_hr=0.01, temperature_f=35) == []
    assert hazards(snow_in_per_hr=1, temperature_f=30) == []  # snow has its own column


def test_low_visibility():
    assert hazards(visibility_miles=0.5) == [Hazard.LOW_VISIBILITY]
    assert hazards(visibility_miles=0.51) == []
    assert hazards(visibility_miles=None) == []  # unknown, which is not the same as clear


def test_thunder_and_cold_fuel():
    assert hazards(has_thunder=True) == [Hazard.THUNDER]
    assert hazards(temperature_f=15) == [Hazard.GELLING]
    assert hazards(temperature_f=16) == []


@pytest.mark.parametrize(
    ("sun", "cloud", "is_blinding"),
    [
        (Sun(WEST, 5), 20, True),
        (Sun(WEST - 25, 12), 60, True),  # at the edge of every limit
        (Sun(WEST - 26, 5), 20, False),  # beside the road
        (Sun(WEST, 13), 20, False),  # above the visor
        (Sun(WEST, -1), 20, False),  # already set
        (Sun(EAST, 5), 20, False),  # in the mirrors
        (Sun(WEST, 5), 61, False),  # behind cloud
        (Sun(WEST, 5), None, False),  # nobody knows
    ],
)
def test_glare_needs_a_low_clear_sun_ahead(sun, cloud, is_blinding):
    assert (Hazard.GLARE in hazards(sun, heading=WEST, cloud_percent=cloud)) is is_blinding


def test_glare_works_across_north():
    """359 and 1 degree are two degrees apart, not 358."""
    assert hazards(Sun(1, 5), heading=359, cloud_percent=0) == [Hazard.GLARE]
