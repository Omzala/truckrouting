import itertools

import httpx
import pytest

from planner.domain.geo import Coordinate, encode_polyline
from planner.providers.errors import NoRouteError, UpstreamError
from planner.providers.http import JsonClient
from planner.providers.routing.base import Waypoint, main_highways
from planner.providers.routing.osrm import Osrm
from planner.providers.routing.valhalla import Valhalla
from tests import fakes

OMAHA = Coordinate(41.26, -95.94)
DENVER = Coordinate(39.74, -104.99)
LINCOLN = Coordinate(40.81, -96.70)


@pytest.fixture
def valhalla():
    return Valhalla(JsonClient("https://valhalla.test", user_agent="tests"))


@pytest.fixture
def osrm():
    return Osrm(JsonClient("https://osrm.test", user_agent="tests"))


def test_valhalla_returns_the_route_and_its_alternates(valhalla, upstream):
    direct = fakes.valhalla_trip(fakes.road(OMAHA, DENVER), mph=60, name="I 80 West")
    other = fakes.valhalla_trip(fakes.road(OMAHA, LINCOLN, DENVER), mph=50, name="US 6")
    upstream.post("https://valhalla.test/route").respond(json=fakes.valhalla_answer(direct, other))

    first, second = valhalla.alternatives(OMAHA, DENVER, 40_000)
    assert first.highways == ("I-80",)
    assert second.highways == ("US-6",)
    assert first.drive_seconds == pytest.approx(first.miles / 60 * 3600, rel=1e-3)


def test_valhalla_is_told_the_truck_weight_in_tonnes(valhalla, upstream):
    trip = fakes.valhalla_trip(fakes.road(OMAHA, DENVER))
    route = upstream.post("https://valhalla.test/route").respond(json=fakes.valhalla_answer(trip))
    valhalla.alternatives(OMAHA, DENVER, 46_000)

    sent = fakes.sent_json(route.calls.last.request)
    assert sent["costing"] == "truck"
    # A 34,000 lb empty truck plus 46,000 lb of load is the 80,000 lb legal limit: 36.29 tonnes.
    assert sent["costing_options"]["truck"] == {"weight": 36.29, "top_speed": 105}


def test_valhalla_passes_through_a_waypoint_in_the_right_direction(valhalla, upstream):
    trip = fakes.valhalla_trip(fakes.road(OMAHA, LINCOLN, DENVER))
    route = upstream.post("https://valhalla.test/route").respond(json=fakes.valhalla_answer(trip))
    valhalla.via(OMAHA, Waypoint(LINCOLN, 255.4, main_roads_only=True), DENVER, 40_000)

    middle = fakes.sent_json(route.calls.last.request)["locations"][1]
    assert middle["type"] == "through"
    assert middle["heading"] == 255
    assert middle["search_filter"] == {"min_road_class": "trunk"}


@pytest.mark.parametrize(("code", "expected"), [(442, NoRouteError), (171, NoRouteError),
                                                (199, UpstreamError)])  # fmt: skip
def test_valhalla_tells_no_route_apart_from_a_failure(valhalla, upstream, code, expected):
    upstream.post("https://valhalla.test/route").respond(400, json={"error_code": code})
    with pytest.raises(expected):
        valhalla.alternatives(OMAHA, DENVER, 40_000)


def osrm_route(points, mph):
    meters = 0.0
    steps = []
    for a, b in itertools.pairwise(points):
        length = fakes.distance_miles(a, b) * fakes.METERS_PER_MILE
        meters += length
        steps.append({
            "geometry": encode_polyline([a, b], 6),
            "distance": length,
            "duration": length / fakes.METERS_PER_MILE / mph * 3600,
            "ref": "I 80; US 6",
        })  # fmt: skip
    arrive = {"geometry": encode_polyline([b, b], 6), "distance": 0, "duration": 0}
    return {"legs": [{"steps": [*steps, arrive]}], "distance": meters}


def test_osrm_times_are_capped_at_truck_speed(osrm, upstream):
    points = fakes.road(OMAHA, DENVER, spacing=50)
    upstream.get(url__startswith="https://osrm.test/route/v1/driving/").respond(
        json={"code": "Ok", "routes": [osrm_route(points, mph=80), osrm_route(points, mph=50)]}
    )
    fast, slow = osrm.alternatives(OMAHA, DENVER, 40_000)
    assert fast.miles / (fast.drive_seconds / 3600) == pytest.approx(65, rel=1e-3)
    assert slow.miles / (slow.drive_seconds / 3600) == pytest.approx(50, rel=1e-3)
    assert fast.highways == ("I-80",)


def test_osrm_no_route(osrm, upstream):
    upstream.get(url__startswith="https://osrm.test/").mock(
        return_value=httpx.Response(400, json={"code": "NoRoute", "message": "Impossible route."})
    )
    with pytest.raises(NoRouteError):
        osrm.alternatives(OMAHA, DENVER, 40_000)


def test_routes_are_named_after_their_longest_highways_in_driving_order():
    sections = [
        (["Main Street"], 2),
        (["I 90 West", "I 94 West"], 60),
        (["US 20"], 5),  # too short to be worth naming
        (["I 80 West", "Lincoln Highway"], 400),
        (["US 34", "I 76 West"], 180),  # an interstate's number wins over a US route's
        (["CO 7"], 3),
    ]
    assert main_highways(sections) == ("I-90", "I-80", "I-76")
