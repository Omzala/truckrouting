from datetime import UTC, datetime, timedelta, timezone

import pytest

from planner.domain.geo import Coordinate
from planner.domain.sun import Sun, sun_at

CHICAGO = Coordinate(41.88, -87.63)
CST = timezone(timedelta(hours=-6))
# At sunrise and sunset the sun's centre is this far down: half its width, plus refraction.
ON_THE_HORIZON = -0.83


@pytest.mark.parametrize(
    ("moment", "azimuth"),
    [
        (datetime(2026, 12, 30, 7, 18, tzinfo=CST), 121),  # sunrise, in the south-east
        (datetime(2026, 12, 30, 16, 29, tzinfo=CST), 239),  # sunset, in the south-west
    ],
)
def test_matches_published_sunrise_and_sunset(moment, azimuth):
    sun = sun_at(CHICAGO, moment)
    assert sun.elevation == pytest.approx(ON_THE_HORIZON, abs=0.25)  # about a minute and a half
    assert sun.azimuth == pytest.approx(azimuth, abs=1)


def test_is_highest_in_the_south_at_noon_in_june():
    readings = [
        sun_at(CHICAGO, datetime(2026, 6, 21, tzinfo=UTC) + timedelta(minutes=m))
        for m in range(0, 24 * 60, 5)
    ]
    highest = max(readings, key=lambda sun: sun.elevation)
    assert highest.elevation == pytest.approx(90 - CHICAGO.lat + 23.44, abs=0.1)
    assert highest.azimuth == pytest.approx(180, abs=3)


def test_dusk_is_not_yet_dark():
    sunset = datetime(2026, 12, 30, 16, 29, tzinfo=CST)
    assert not sun_at(CHICAGO, sunset + timedelta(minutes=15)).is_down
    assert sun_at(CHICAGO, sunset + timedelta(minutes=45)).is_down


@pytest.mark.parametrize(
    ("place", "moment", "azimuth", "elevation"),
    [
        # From the PyEphem astronomy library, without refraction.
        (CHICAGO, datetime(2026, 12, 30, 13, 30, tzinfo=UTC), 123.007, 1.070),
        (Coordinate(47.61, -122.33), datetime(2027, 3, 20, 15, 0, tzinfo=UTC), 98.077, 7.187),
        (Coordinate(25.76, -80.19), datetime(2026, 6, 21, 23, 30, tzinfo=UTC), 292.023, 8.420),
        (Coordinate(39.74, -104.99), datetime(2028, 9, 22, 1, 15, tzinfo=UTC), 273.710, -4.188),
        (CHICAGO, datetime(2030, 2, 11, 22, 45, tzinfo=UTC), 246.442, 5.026),
    ],
)
def test_agrees_with_an_astronomy_library(place, moment, azimuth, elevation):
    sun = sun_at(place, moment)
    assert sun.azimuth == pytest.approx(azimuth, abs=0.01)
    assert sun.elevation == pytest.approx(elevation, abs=0.01)


def test_it_is_dark_from_six_degrees_below_the_horizon():
    assert not Sun(azimuth=250, elevation=-6).is_down
    assert Sun(azimuth=250, elevation=-6.1).is_down
