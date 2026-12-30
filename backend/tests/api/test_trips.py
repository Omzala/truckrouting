from datetime import UTC, datetime, timedelta
from itertools import pairwise
from zoneinfo import ZoneInfo

import pytest

from planner.domain.geo import decode_polyline
from tests import fakes
from tests.api.conftest import CHICAGO, DENVER, OMAHA

TRIPS = "/api/v1/trips/"
CORRIDOR = "/api/v1/corridor/"


def post(api, body):
    return api.post(TRIPS, body, content_type="application/json")


@pytest.fixture
def plan(api, trip, three_routes, windy_nebraska):
    response = post(api, trip)
    assert response.status_code == 200, response.json()
    return response.json()


def test_recommends_the_calm_route_over_the_fast_one(plan):
    """I-80 is quickest, but 38 mph with 42,000 lb is Severe. I-70 is slower and calm."""
    fast, calm = plan["routes"][0], plan["routes"][1]
    assert fast["highways"] == ["I-80"]
    assert fast["score"]["severe_miles"] > 100
    assert calm["highways"] == ["I-70"]
    assert calm["score"]["severe_miles"] == 0
    assert calm["travel_seconds"] > fast["travel_seconds"]
    assert plan["recommendation"]["route_id"] == calm["id"]
    assert {"route_id": "A", "decided_by": "severe_miles"} in plan["recommendation"]["comparisons"]


def test_the_same_wind_is_only_high_for_a_lighter_load(api, trip, three_routes, windy_nebraska):
    plan = post(api, trip | {"load_lb": 40_000}).json()
    assert plan["routes"][0]["worst"] == "high"
    assert plan["routes"][0]["score"]["severe_miles"] == 0
    assert plan["risk_starts"]["wind_mph"] == [25, 35, 45, 45]


def test_miles_by_level_add_up_to_the_route(plan):
    for route in plan["routes"]:
        assert sum(route["miles_by_level"].values()) == pytest.approx(route["miles"], abs=0.3)


def test_stretches_cut_the_geometry_from_end_to_end(plan):
    for route in plan["routes"]:
        points = decode_polyline(route["geometry"], 5)
        stretches = route["stretches"]
        assert stretches[0]["from_vertex"] == 0
        assert stretches[-1]["to_vertex"] == len(points) - 1
        for before, after in pairwise(stretches):
            assert before["to_vertex"] == after["from_vertex"]
            assert before["level"] != after["level"]


def test_checkpoints_carry_local_time_place_and_reason(plan):
    omaha = next(c for c in plan["routes"][0]["checkpoints"] if 440 < c["mile"] <= 450)
    assert omaha["timezone"] == "America/Chicago"
    assert omaha["near"].endswith(("NE", "IA"))
    assert omaha["risk"] == {
        "level": "severe",
        "wind": "severe",
        "rain": "low",
        "snow": "low",
        "load_rule_applied": True,
    }
    denver = plan["routes"][0]["checkpoints"][-1]
    assert (denver["near"], denver["timezone"]) == ("Denver, CO", "America/Denver")


@pytest.mark.parametrize("interval", [10, 25, 50])
def test_offers_the_three_spacings_of_the_brief(api, trip, three_routes, windy_nebraska, interval):
    route = post(api, trip | {"interval_miles": interval}).json()["routes"][0]
    miles = [checkpoint["mile"] for checkpoint in route["checkpoints"]]
    assert miles[:3] == [0, interval, 2 * interval]
    assert miles[-1] == route["miles"]


def test_departure_without_an_offset_is_local_to_the_origin(plan, trip):
    wall_clock = datetime.fromisoformat(trip["departure"])
    expected = wall_clock.replace(tzinfo=ZoneInfo("America/Chicago")).astimezone(UTC)
    assert datetime.fromisoformat(plan["departure"]) == expected


def test_rest_is_part_of_the_arrival_time_unless_switched_off(
    api, trip, plan, three_routes, windy_nebraska
):
    route = plan["routes"][0]
    assert [r["kind"] for r in route["rests"]] == ["break", "off_duty"]
    assert route["travel_seconds"] - route["drive_seconds"] == 10.5 * 3600

    team = post(api, trip | {"rest_breaks": False}).json()["routes"][0]
    assert team["rests"] == []
    assert team["travel_seconds"] == team["drive_seconds"]


def test_replanning_for_another_load_reuses_routes_and_weather(
    api, trip, plan, three_routes, windy_nebraska
):
    requests = (three_routes.call_count, windy_nebraska.call_count)
    post(api, trip | {"load_lb": 41_000})
    assert (three_routes.call_count, windy_nebraska.call_count) == requests


def test_heatmap_loads_from_the_plans_token(api, plan):
    response = api.get(CORRIDOR, {"token": plan["corridor_token"]})
    assert response.status_code == 200
    heatmap = response.json()
    cells = heatmap["grid"]["cells"]
    assert 0 < len(cells) <= 200
    assert heatmap["start"] == plan["departure"]
    for condition in heatmap["conditions"].values():
        assert len(condition["values"]) == len(cells)
        assert {len(hours) for hours in condition["values"]} == {49}  # hour 0 to hour 48
    assert max(max(v) for v in heatmap["conditions"]["wind_mph"]["values"]) == 380


def test_says_whether_the_routes_are_fit_for_trucks(api, trip, upstream, windy_nebraska):
    """OSRM knows nothing of low bridges, so the driver has to be told when it was used."""
    upstream.post("https://valhalla.test/route").respond(503)
    upstream.get(host="osrm.test").respond(
        json=fakes.osrm_answer(fakes.road(CHICAGO, OMAHA, DENVER), fakes.road(CHICAGO, DENVER))
    )
    plan = post(api, trip).json()
    assert plan["sources"]["routing"] == "OSRM"
    assert plan["sources"]["routes_are_for_trucks"] is False


def test_routes_come_first_and_the_plan_reuses_them(api, trip, three_routes, windy_nebraska):
    routes = api.post("/api/v1/routes/", trip, content_type="application/json").json()["routes"]
    assert [r["highways"] for r in routes] == [["I-80"], ["I-70"], ["I-90"]]
    assert decode_polyline(routes[0]["geometry"], 5)[-1] == DENVER
    assert not windy_nebraska.called

    post(api, trip)
    assert three_routes.call_count == 1


def test_storm_drill_is_labelled_and_reaches_the_heatmap(api, trip, three_routes):
    """No weather service is mocked, so this also proves that a drill never contacts one."""
    plan = post(api, trip | {"storm_drill": True}).json()
    assert plan["sources"]["weather_is_simulated"] is True
    assert plan["routes"][0]["worst"] == "no_travel"
    assert plan["recommendation"]["route_id"] != "A"
    assert plan["recommendation"]["is_safe"] is True

    heatmap = api.get(CORRIDOR, {"token": plan["corridor_token"]}).json()
    assert heatmap["source"] == "Simulated storm"
    assert max(max(v) for v in heatmap["conditions"]["wind_mph"]["values"]) > 450


@pytest.mark.parametrize(
    ("change", "field"),
    [
        ({"load_lb": 0}, "load_lb"),
        ({"load_lb": 80_001}, "load_lb"),
        ({"load_lb": "heavy"}, "load_lb"),
        ({"interval_miles": 30}, "interval_miles"),
        ({"departure": "tomorrow"}, "departure"),
        ({"departure": None}, "departure"),
        ({"departure": "2020-01-01T08:00"}, "departure"),
        ({"departure": f"{datetime.now(UTC) + timedelta(days=9):%Y-%m-%dT%H:%M}"}, "departure"),
        ({"origin": {"lat": 51.5, "lon": -0.12}}, "origin"),  # London
        ({"origin": {"lat": "nan", "lon": -90}}, "origin"),
        ({"origin": {"lat": "inf", "lon": -90}}, "origin"),
        ({"destination": {"lat": 41.88, "lon": -87.63}}, "destination"),  # same as origin
        ({"api_key": "x"}, "api_key"),  # unknown fields are refused, not ignored
    ],
)
def test_invalid_trips_are_refused_before_calling_anyone(api, trip, upstream, change, field):
    response = post(api, trip | change)
    assert response.status_code == 400
    error = response.json()["error"]
    assert error["code"] == "invalid_request"
    assert field in error["fields"]
    assert not upstream.calls


def test_no_route_is_explained(api, trip, upstream):
    upstream.post("https://valhalla.test/route").respond(400, json={"error_code": 442})
    response = post(api, trip)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "no_route"


def test_missing_weather_is_an_error_not_a_safe_route(api, trip, upstream, three_routes):
    upstream.get(host="open-meteo.test").respond(429)
    upstream.get(host="met-norway.test").respond(500)
    response = post(api, trip)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"
