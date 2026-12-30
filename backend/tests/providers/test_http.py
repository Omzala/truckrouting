import httpx
import pytest

from planner.providers import http
from planner.providers.errors import UpstreamError
from planner.providers.http import JsonClient

URL = "https://api.test/data"


@pytest.fixture
def client():
    return JsonClient("https://api.test", user_agent="tests/1.0")


def test_identifies_itself(client, upstream):
    route = upstream.get(URL).respond(json={"ok": True})
    assert client.get("/data", {}) == {"ok": True}
    assert route.calls.last.request.headers["user-agent"] == "tests/1.0"


def test_retries_a_brief_outage_once(client, upstream):
    route = upstream.get(URL)
    route.side_effect = [httpx.Response(503), httpx.Response(200, json=1)]
    assert client.get("/data", {}) == 1

    route.side_effect = [httpx.ConnectError("refused"), httpx.Response(200, json=2)]
    assert client.get("/data", {}) == 2


def test_gives_up_after_the_second_failure(client, upstream):
    route = upstream.get(URL).respond(502)
    with pytest.raises(UpstreamError):
        client.get("/data", {})
    assert route.call_count == 2


@pytest.mark.parametrize("answer", [
    httpx.Response(429),
    httpx.Response(500),
    httpx.Response(200, text="<html>not json</html>"),
    httpx.Response(302, headers={"location": "http://169.254.169.254/latest/meta-data/"}),
])  # fmt: skip
def test_anything_unusable_is_an_upstream_error(client, upstream, answer):
    """The redirect case matters most: following it could expose the host's own credentials."""
    route = upstream.get(URL).mock(return_value=answer)
    with pytest.raises(UpstreamError):
        client.get("/data", {})
    assert route.call_count == 1


def test_a_slow_service_is_not_asked_twice(client, upstream):
    route = upstream.get(URL).mock(side_effect=httpx.ReadTimeout("slow"))
    with pytest.raises(UpstreamError):
        client.get("/data", {})
    assert route.call_count == 1


def test_oversized_answers_are_cut_off(client, upstream, monkeypatch):
    monkeypatch.setattr(http, "MAX_RESPONSE_BYTES", 100)
    upstream.get(URL).respond(text="x" * 101)
    with pytest.raises(UpstreamError, match="oversized"):
        client.get("/data", {})


def test_logs_never_contain_where_the_driver_is_going(client, upstream, caplog):
    upstream.get(URL).respond(500)
    with pytest.raises(UpstreamError) as raised:
        client.get("/data", {"lat": 41.8781})
    assert "api.test" in caplog.text
    assert "41.8781" not in caplog.text + str(raised.value)
