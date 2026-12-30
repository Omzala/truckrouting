import pytest

from planner.domain.weather import ForecastOutOfRangeError
from tests.builders import NOON, forecast, hours


def test_wind_is_interpolated_between_hours():
    rising = forecast(wind=lambda hour: 10 * hour)
    assert rising.at(NOON + hours(2)).wind_mph == 20
    assert rising.at(NOON + hours(2.25)).wind_mph == 22.5


def test_rain_comes_from_the_hour_the_truck_is_in():
    """Rain stamped hour 3 fell between hours 2 and 3, so it belongs to a truck passing at 2:20."""
    burst = forecast(rain=lambda hour: 0.6 if hour == 3 else 0)
    assert burst.at(NOON + hours(1.99)).rain_in_per_hr == 0
    assert burst.at(NOON + hours(2)).rain_in_per_hr == 0.6
    assert burst.at(NOON + hours(2 + 1 / 3)).rain_in_per_hr == 0.6
    assert burst.at(NOON + hours(3)).rain_in_per_hr == 0


def test_moments_outside_the_forecast_are_refused():
    short = forecast(hours=5)
    short.at(NOON + hours(3.9))
    for moment in (NOON - hours(0.1), NOON + hours(4), NOON + hours(50)):
        with pytest.raises(ForecastOutOfRangeError):
            short.at(moment)
