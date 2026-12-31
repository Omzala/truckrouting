import pytest

from planner.domain.geo import Coordinate
from planner.domain.warnings import Severity
from planner.providers.alerts.national_weather_service import NationalWeatherService
from planner.providers.errors import UpstreamError
from planner.providers.http import JsonClient
from tests import fakes
from tests.builders import NOON, hours

LEXINGTON = Coordinate(40.7808, -99.7415)
ALERTS = "https://nws.test/alerts/active"


@pytest.fixture
def nws():
    return NationalWeatherService(JsonClient("https://nws.test", user_agent="tests"))


def test_reads_a_warning(nws, upstream):
    alert = fakes.nws_alert(onset=NOON, ends=NOON + hours(18))
    route = upstream.get(ALERTS).respond(json=fakes.nws_answer(alert))
    ((warning,),) = nws.fetch([LEXINGTON])
    assert warning.event == "Winter Storm Warning"
    assert warning.severity is Severity.SEVERE
    assert (warning.starts, warning.ends) == (NOON, NOON + hours(18))
    assert route.calls.last.request.url.params["point"] == "40.78,-99.74"


def test_falls_back_to_when_the_message_expires(nws, upstream):
    alert = fakes.nws_alert(onset=NOON, ends=None)
    upstream.get(ALERTS).respond(json=fakes.nws_answer(alert))
    ((warning,),) = nws.fetch([LEXINGTON])
    assert warning.ends == NOON + hours(2)


@pytest.mark.parametrize(
    ("event", "matters"),
    [
        ("Blizzard Warning", True),
        ("Wind Advisory", True),
        ("Dense Fog Advisory", True),
        ("Severe Thunderstorm Watch", True),
        ("Flash Flood Warning", True),
        ("Small Craft Advisory", False),
        ("Air Quality Alert", False),
        ("Rip Current Statement", False),
        ("Wind Chill Advisory", False),  # cold for people outdoors
    ],
)
def test_keeps_only_what_matters_to_a_truck(nws, upstream, event, matters):
    alert = fakes.nws_alert(event, onset=NOON, ends=NOON + hours(1))
    upstream.get(ALERTS).respond(json=fakes.nws_answer(alert))
    (warnings,) = nws.fetch([LEXINGTON])
    assert bool(warnings) is matters


def test_ignores_a_cancelled_warning(nws, upstream):
    alert = fakes.nws_alert(onset=NOON, ends=NOON + hours(1), message="Cancel")
    upstream.get(ALERTS).respond(json=fakes.nws_answer(alert))
    assert nws.fetch([LEXINGTON]) == [[]]


def test_a_refusal_is_an_error_and_not_a_clear_sky(nws, upstream):
    upstream.get(ALERTS).respond(400, json={"title": "Bad Request"})
    with pytest.raises(UpstreamError):
        nws.fetch([LEXINGTON])
