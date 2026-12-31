from datetime import timedelta

import httpx
import pytest

from planner.domain.geo import Coordinate, travel
from planner.providers.errors import UpstreamError
from planner.providers.http import JsonClient
from planner.providers.weather.met_norway import MetNorway
from planner.providers.weather.open_meteo import OpenMeteo
from planner.providers.weather.storm_drill import StormDrill
from tests import fakes
from tests.builders import NOON, hours

HERE = Coordinate(41.0, -100.0)
THERE = Coordinate(42.0, -101.0)
FORECAST = "https://open-meteo.test/v1/forecast"


@pytest.fixture
def open_meteo():
    return OpenMeteo(JsonClient("https://open-meteo.test", user_agent="tests"))


@pytest.fixture
def met_norway():
    return MetNorway(JsonClient("https://met-norway.test", user_agent="tests"))


def test_open_meteo_adds_showers_to_steady_rain(open_meteo, upstream):
    place = fakes.open_meteo_place(NOON, 6, rain=0.1, showers=0.2)
    upstream.get(FORECAST).respond(json=place)
    (forecast,) = open_meteo.fetch([HERE], NOON, NOON + hours(5))
    assert forecast.at(NOON).rain_in_per_hr == 0.3


@pytest.mark.parametrize(("unit", "amount"), [("inch", 1.0), ("cm", 2.54)])
def test_open_meteo_snow_is_converted_from_the_unit_it_declares(open_meteo, upstream, unit, amount):
    place = fakes.open_meteo_place(NOON, 6, snowfall=amount, unit=unit)
    upstream.get(FORECAST).respond(json=place)
    (forecast,) = open_meteo.fetch([HERE], NOON, NOON + hours(5))
    assert forecast.at(NOON).snow_in_per_hr == 1.0


def test_open_meteo_splits_many_places_into_batches_and_keeps_their_order(open_meteo, upstream):
    route = upstream.get(FORECAST).mock(
        side_effect=lambda request: fakes.open_meteo(request, wind=lambda lat, lon: lat)
    )
    places = [Coordinate(30 + i / 10, -100) for i in range(150)]
    forecasts = open_meteo.fetch(places, NOON, NOON + hours(5))
    assert route.call_count == 2
    assert [f.wind_mph[0] for f in forecasts] == [round(p.lat, 2) for p in places]


def test_open_meteo_fills_single_missing_hours_but_not_missing_forecasts(open_meteo, upstream):
    place = fakes.open_meteo_place(NOON, 4)
    place["hourly"]["wind_speed_10m"] = [None, 10, None, 30]
    route = upstream.get(FORECAST).respond(json=place)
    (forecast,) = open_meteo.fetch([HERE], NOON, NOON + hours(3))
    assert forecast.wind_mph == [10, 10, 10, 30]

    place["hourly"]["wind_speed_10m"] = [None] * 4
    route.respond(json=place)
    with pytest.raises(UpstreamError):
        open_meteo.fetch([HERE], NOON, NOON + hours(3))


@pytest.mark.parametrize("answer", [
    httpx.Response(429, json={"error": True, "reason": "Minutely API request limit exceeded."}),
    httpx.Response(400, json={"error": True, "reason": "Parameter out of range"}),
])  # fmt: skip
def test_open_meteo_refusals_are_upstream_errors(open_meteo, upstream, answer):
    upstream.get(FORECAST).mock(return_value=answer)
    with pytest.raises(UpstreamError):
        open_meteo.fetch([HERE, THERE], NOON, NOON + hours(3))


def respond_with(upstream, entries):
    upstream.get("https://met-norway.test/weatherapi/locationforecast/2.0/compact").respond(
        json={
            "geometry": {"type": "Point", "coordinates": [-100.0, 41.0, 800]},
            "properties": {"timeseries": entries},
        }
    )


def test_met_norway_converts_units_and_times_rain_to_the_hour_it_falls_in(met_norway, upstream):
    """MET Norway stamps rain at the *start* of its hour, and the rest of the app at the end."""
    respond_with(
        upstream,
        [
            fakes.met_norway_entry(NOON + hours(h), wind_mps=10, celsius=8, millimetres=mm)
            for h, mm in enumerate([0, 25.4, 0, 0, 0])
        ],
    )
    (forecast,) = met_norway.fetch([HERE], NOON, NOON + hours(4))
    assert forecast.at(NOON).wind_mph == 22.4
    assert forecast.at(NOON).temperature_f == 46
    assert forecast.at(NOON).gust_mph is None
    rain = [forecast.at(NOON + hours(h)).rain_in_per_hr for h in (0.5, 1.5, 2.5)]
    assert rain == [0, 1.0, 0]


def test_met_norway_counts_precipitation_as_snow_when_freezing(met_norway, upstream):
    respond_with(
        upstream,
        [
            fakes.met_norway_entry(NOON + hours(h), wind_mps=1, celsius=-5, millimetres=2.54)
            for h in range(4)
        ],
    )
    (forecast,) = met_norway.fetch([HERE], NOON, NOON + hours(3))
    now = forecast.at(NOON)
    assert (now.rain_in_per_hr, now.snow_in_per_hr) == (0, 0.7)  # 0.1 in of water, 7 to 1


def test_met_norway_spreads_six_hour_totals(met_norway, upstream):
    respond_with(
        upstream,
        [
            fakes.met_norway_entry(
                NOON + hours(6 * i), wind_mps=2 * i, celsius=5, millimetres=6 * 25.4, hours=6
            )
            for i in range(3)
        ],
    )
    (forecast,) = met_norway.fetch([HERE], NOON, NOON + hours(12))
    middle = forecast.at(NOON + hours(3))
    assert middle.rain_in_per_hr == 1.0
    assert middle.wind_mph == 2.2  # halfway between 0 and 2 m/s


def test_met_norway_refuses_dates_beyond_its_forecast(met_norway, upstream):
    respond_with(upstream, [fakes.met_norway_entry(NOON, wind_mps=1, celsius=5, millimetres=0)])
    with pytest.raises(UpstreamError):
        met_norway.fetch([HERE], NOON, NOON + hours(1))


def test_storm_drill_peaks_at_its_centre_and_time():
    storm = StormDrill(centre=HERE, peak=NOON + hours(5), radius_miles=80)
    far = travel(HERE, 0, 400)
    at_centre, at_distance = storm.fetch([HERE, far], NOON, NOON + timedelta(hours=10))
    assert max(at_centre.wind_mph) == at_centre.wind_mph[5] == pytest.approx(54)
    assert at_centre.wind_mph[5] > at_centre.wind_mph[0] + 20
    assert max(at_distance.wind_mph) < 12


def test_storm_drill_keeps_its_snow_and_wind_together():
    """Snow is stamped at the end of its hour. A truck must not meet it before the wind."""
    storm = StormDrill(centre=HERE, peak=NOON + hours(5), radius_miles=15)
    along_its_track = [travel(HERE, 75, miles) for miles in range(-30, 31, 2)]
    now = [f.at(NOON + hours(5)) for f in storm.fetch(along_its_track, NOON, NOON + hours(10))]
    windiest = max(range(len(now)), key=lambda i: now[i].wind_mph)
    wettest = max(range(len(now)), key=lambda i: now[i].snow_in_per_hr + now[i].rain_in_per_hr)
    assert abs(windiest - wettest) * 2 <= 4  # miles apart


def test_open_meteo_reads_what_the_road_makes_of_the_weather(open_meteo, upstream):
    """None of this decides the risk level, but a side wind and a whiteout are worth a warning."""
    place = fakes.open_meteo_place(NOON, 6)
    place["hourly"] |= {
        "wind_direction_10m": [350, 10, 20, 30, 40, 50],
        "visibility": [None, 2640, 5280, 5280, 5280, 5280],
        "cloud_cover": [0, 40, 100, 100, 100, 100],
        "weather_code": [0, 96, None, 3, 3, 3],
    }
    place["elevation"] = 1000
    upstream.get(FORECAST).respond(json=place)
    (forecast,) = open_meteo.fetch([HERE], NOON, NOON + hours(5))
    now, soon = forecast.at(NOON), forecast.at(NOON + hours(1))
    assert (now.wind_from, now.visibility_miles, now.has_thunder) == (350, None, False)
    assert (soon.wind_from, soon.visibility_miles, soon.has_thunder) == (10, 0.5, True)
    assert soon.cloud_percent == 40
    assert forecast.at(NOON + hours(2)).has_thunder is False
    assert round(forecast.elevation_ft) == 3281


def test_met_norway_reads_wind_direction_cloud_thunder_and_height(met_norway, upstream):
    entries = [
        fakes.met_norway_entry(NOON + hours(h), wind_mps=5, celsius=8, millimetres=0)
        for h in range(4)
    ]
    entries[1]["data"]["instant"]["details"] |= {
        "wind_from_direction": 200.5,
        "cloud_area_fraction": 12.5,
    }
    entries[1]["data"]["next_1_hours"]["summary"] = {"symbol_code": "heavyrainandthunder"}
    respond_with(upstream, entries)
    (forecast,) = met_norway.fetch([HERE], NOON, NOON + hours(3))
    now, later = forecast.at(NOON), forecast.at(NOON + hours(1))
    assert (now.wind_from, now.cloud_percent, now.has_thunder) == (None, None, False)
    assert (later.wind_from, later.cloud_percent, later.has_thunder) == (200.5, 12.5, True)
    assert later.visibility_miles is None  # not in this forecast
    assert round(forecast.elevation_ft) == 2625


def test_storm_drill_turns_the_wind_around_its_centre():
    """Anticlockwise and inwards: an east wind to its north, and a west wind to its south."""
    storm = StormDrill(centre=HERE, peak=NOON, radius_miles=80)
    north, south = (travel(HERE, bearing, 60) for bearing in (0, 180))
    from_north, from_south = storm.fetch([north, south], NOON, NOON + hours(1))
    assert from_north.wind_from[0] == pytest.approx(70)
    assert from_south.wind_from[0] == pytest.approx(250)
    assert from_north.visibility_miles[0] < 5 < from_south.visibility_miles[0]
