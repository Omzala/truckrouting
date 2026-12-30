from __future__ import annotations

import pytest
import respx
from django.core.cache import cache

from planner.providers import http


@pytest.fixture(autouse=True)
def fresh_cache():
    cache.clear()


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    """Rate limits towards public servers are real time, which tests should not spend."""
    monkeypatch.setattr(http.Pacer, "wait", lambda self: None)


@pytest.fixture
def upstream():
    """Stands in for every third-party service. A request nobody expected fails the test."""
    with respx.mock(assert_all_called=False) as router:
        yield router
