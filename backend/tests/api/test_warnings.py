from datetime import datetime

import pytest

from tests import fakes
from tests.api.test_trips import post
from tests.builders import hours

WARNINGS = "/api/v1/warnings/"
ALERTS = "https://nws.test/alerts/active"


@pytest.fixture
def plan(api, trip, three_routes, windy_nebraska):
    return post(api, trip).json()


def test_warnings_are_matched_to_when_the_truck_passes(api, plan, upstream):
    """A blizzard over eastern Nebraska that is out when the truck gets there, eight hours in."""
    left = datetime.fromisoformat(plan["departure"])
    blizzard = fakes.nws_alert("Blizzard Warning", onset=left + hours(4), ends=left + hours(12))
    calm, stormy = fakes.nws_answer(), fakes.nws_answer(blizzard)

    def answer(request):
        lon = float(request.url.params["point"].split(",")[1])
        return fakes.httpx.Response(200, json=stormy if -98 < lon < -95 else calm)

    upstream.get(ALERTS).mock(side_effect=answer)
    response = api.get(WARNINGS, {"token": plan["routes"][0]["warnings_token"]})
    assert response.status_code == 200
    (warning,) = response.json()["warnings"]
    assert warning["event"] == "Blizzard Warning"
    assert warning["is_met"] is True
    assert 350 < warning["from_mile"] < warning["to_mile"] < 600
    assert warning["timezone"] == "America/Chicago"
    assert warning["near"].endswith(("NE", "IA"))


def test_asks_about_a_limited_number_of_places_and_remembers_them(api, trip, plan, upstream):
    route = upstream.get(ALERTS).respond(json=fakes.nws_answer())
    token = plan["routes"][0]["warnings_token"]
    assert api.get(WARNINGS, {"token": token}).json()["warnings"] == []
    asked = route.call_count
    assert 10 < asked <= 24
    api.get(WARNINGS, {"token": token})
    assert route.call_count == asked


def test_a_made_up_storm_has_no_official_warnings(api, trip, three_routes):
    plan = post(api, trip | {"storm_drill": True}).json()
    assert {route["warnings_token"] for route in plan["routes"]} == {None}


def test_only_accepts_its_own_tokens(api, plan, upstream):
    # The last character of a signature holds four bits, so a real one never ends in "B".
    forged = plan["routes"][0]["warnings_token"][:-1] + "B"
    for token in ("", "x", plan["corridor_token"], forged):
        assert api.get(WARNINGS, {"token": token}).status_code == 400
    assert not upstream.get(ALERTS).called


def test_an_outage_is_said_and_not_shown_as_no_warnings(api, plan, upstream):
    upstream.get(ALERTS).respond(500)
    response = api.get(WARNINGS, {"token": plan["routes"][0]["warnings_token"]})
    assert response.status_code == 503
