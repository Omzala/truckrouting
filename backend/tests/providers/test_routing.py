import httpx
import pytest

from planner.domain.geo import Coordinate
from planner.domain.trucks import Truck
from planner.providers.errors import NoRouteError, UnsupportedError, UpstreamError
from planner.providers.http import JsonClient
from planner.providers.routing.base import Waypoint, main_highways
from planner.providers.routing.osrm import Osrm
from planner.providers.routing.valhalla import Valhalla
from tests import fakes

TRUCK = Truck(load_lb=40_000)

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

    first, second = valhalla.alternatives(OMAHA, DENVER, TRUCK)
    assert first.highways == ("I-80",)
    assert second.highways == ("US-6",)
    assert first.drive_seconds == pytest.approx(first.miles / 60 * 3600, rel=1e-3)


def test_valhalla_is_told_what_truck_it_is_for_in_metric(valhalla, upstream):
    trip = fakes.valhalla_trip(fakes.road(OMAHA, DENVER))
    route = upstream.post("https://valhalla.test/route").respond(json=fakes.valhalla_answer(trip))
    valhalla.alternatives(OMAHA, DENVER, Truck(load_lb=46_000, height_ft=14, hazmat=True))

    sent = fakes.sent_json(route.calls.last.request)
    assert sent["costing"] == "truck"
    # A 34,000 lb empty truck plus 46,000 lb of load is the 80,000 lb legal limit: 36.29 tonnes.
    # Nothing else: a `top_speed` would make Valhalla avoid interstates.
    assert sent["costing_options"]["truck"] == {"weight": 36.29, "height": 4.27, "hazmat": True}


def test_valhalla_passes_through_a_waypoint_in_the_right_direction(valhalla, upstream):
    trip = fakes.valhalla_trip(fakes.road(OMAHA, LINCOLN, DENVER))
    route = upstream.post("https://valhalla.test/route").respond(json=fakes.valhalla_answer(trip))
    valhalla.via(OMAHA, Waypoint(LINCOLN, 255.4, main_roads_only=True), DENVER, TRUCK)

    middle = fakes.sent_json(route.calls.last.request)["locations"][1]
    assert middle["type"] == "through"
    assert middle["heading"] == 255
    assert middle["search_filter"] == {"min_road_class": "primary"}


def test_valhalla_drives_a_long_detour_in_two_halves(valhalla, upstream):
    """Chicago to Denver fits within the server's distance limit, but not by way of Topeka."""
    chicago, topeka = Coordinate(41.88, -87.63), Coordinate(39.05, -95.68)
    route = upstream.post("https://valhalla.test/route").mock(
        side_effect=[
            httpx.Response(200, json=fakes.valhalla_answer(fakes.valhalla_trip(road, 60, name)))
            for road, name in (
                (fakes.road(chicago, topeka), "I 72 West"),
                (fakes.road(topeka, DENVER), "I 70 West"),
            )
        ]
    )
    whole = valhalla.via(chicago, Waypoint(topeka, 260, main_roads_only=True), DENVER, TRUCK)
    assert [len(fakes.sent_json(c.request)["locations"]) for c in route.calls] == [2, 2]
    assert (whole.path.points[0], whole.path.points[-1]) == (chicago, DENVER)
    assert whole.highways == ("I-72", "I-70")
    assert whole.drive_seconds == pytest.approx(whole.miles / 60 * 3600, rel=1e-3)


def test_valhalla_declines_trips_beyond_its_limit_without_asking(valhalla, upstream):
    with pytest.raises(UnsupportedError):
        valhalla.alternatives(Coordinate(34.05, -118.24), Coordinate(40.71, -74.0), TRUCK)
    assert not upstream.calls


@pytest.mark.parametrize(
    ("code", "expected"),
    [
        (442, NoRouteError),
        (171, NoRouteError),
        (154, UnsupportedError),  # beyond the distance this server accepts
        (199, UpstreamError),
    ],
)
def test_valhalla_tells_no_route_apart_from_a_failure(valhalla, upstream, code, expected):
    upstream.post("https://valhalla.test/route").respond(400, json={"error_code": code})
    with pytest.raises(expected):
        valhalla.alternatives(OMAHA, DENVER, TRUCK)


def test_valhalla_times_are_capped_at_truck_speed(valhalla, upstream):
    trip = fakes.valhalla_trip(fakes.road(OMAHA, DENVER), mph=75)
    upstream.post("https://valhalla.test/route").respond(json=fakes.valhalla_answer(trip))
    (route,) = valhalla.alternatives(OMAHA, DENVER, TRUCK)
    assert route.miles / (route.drive_seconds / 3600) == pytest.approx(65, rel=1e-3)


def test_osrm_times_are_capped_at_truck_speed(osrm, upstream):
    points = fakes.road(OMAHA, DENVER, spacing=50)
    upstream.get(url__startswith="https://osrm.test/route/v1/driving/").respond(
        json=fakes.osrm_answer(points, points, mph=(80, 50))
    )
    fast, slow = osrm.alternatives(OMAHA, DENVER, TRUCK)
    assert fast.miles / (fast.drive_seconds / 3600) == pytest.approx(65, rel=1e-3)
    assert slow.miles / (slow.drive_seconds / 3600) == pytest.approx(50, rel=1e-3)
    assert fast.highways == ("I-80",)


def test_osrm_no_route(osrm, upstream):
    upstream.get(url__startswith="https://osrm.test/").mock(
        return_value=httpx.Response(400, json={"code": "NoRoute", "message": "Impossible route."})
    )
    with pytest.raises(NoRouteError):
        osrm.alternatives(OMAHA, DENVER, TRUCK)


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


def test_canadian_highways_have_numbers_only():
    sections = [(["401", "Macdonald-Cartier Freeway"], 112), (["402", "Highway 402"], 61)]
    assert main_highways(sections) == ("HWY-401", "HWY-402")


def test_numbers_that_are_on_no_road_sign_are_left_out():
    sections = [
        (["NY 984C"], 137),
        (["I 81 North"], 68),
        (["NY 17 West"], 60),
        (["I 90 West"], 136),
    ]
    assert main_highways(sections) == ("I-81", "NY-17", "I-90")
