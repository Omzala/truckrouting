import pytest

from planner.providers.errors import NoRouteError, UnsupportedError, UpstreamError
from planner.services import fallback
from planner.services.fallback import Fallback


class Service:
    def __init__(self, name, answer):
        self.name = name
        self.answer = answer
        self.calls = 0

    def ask(self):
        self.calls += 1
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


@pytest.fixture
def clock(monkeypatch):
    class Clock:
        now = 1_000.0

    monkeypatch.setattr(fallback.time, "monotonic", lambda: Clock.now)
    return Clock


def test_a_failed_service_is_left_alone_for_a_while(clock):
    first, backup = Service("first", UpstreamError()), Service("backup", "from backup")
    services = Fallback([first, backup])
    assert services.ask(Service.ask) == (backup, "from backup")
    assert services.ask(Service.ask) == (backup, "from backup")
    assert first.calls == 1

    clock.now += fallback.PAUSE_SECONDS + 1
    first.answer = "back again"
    assert services.ask(Service.ask) == (first, "back again")


def test_a_paused_service_is_still_the_last_resort(clock):
    first, backup = Service("first", UpstreamError()), Service("backup", "ok")
    services = Fallback([first, backup])
    services.ask(Service.ask)
    first.answer, backup.answer = "recovered", UpstreamError()
    assert services.ask(Service.ask) == (first, "recovered")


def test_a_question_beyond_a_service_is_not_held_against_it(clock):
    first, backup = Service("first", UnsupportedError()), Service("backup", "ok")
    services = Fallback([first, backup])
    assert services.ask(Service.ask) == (backup, "ok")
    first.answer = "this one I can answer"
    assert services.ask(Service.ask) == (first, "this one I can answer")


def test_fails_when_nobody_answers(clock):
    with pytest.raises(UpstreamError):
        Fallback([Service("only", UpstreamError())]).ask(Service.ask)


def test_an_answer_that_is_bad_news_is_not_a_failure(clock):
    first, backup = Service("first", NoRouteError()), Service("backup", "a car route")
    services = Fallback([first, backup])
    with pytest.raises(NoRouteError):
        services.ask(Service.ask)
    assert backup.calls == 0
