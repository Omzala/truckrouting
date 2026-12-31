from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from django.test import Client

from planner.domain.geo import Coordinate
from planner.services import container
from tests import fakes

CHICAGO = Coordinate(41.88, -87.63)
DENVER = Coordinate(39.74, -104.99)
OMAHA = Coordinate(41.26, -95.94)
KANSAS_CITY = Coordinate(39.10, -94.58)
SIOUX_FALLS = Coordinate(43.55, -96.73)


@pytest.fixture(autouse=True)
def fresh_services():
    container.trip_planner.cache_clear()
    container.place_search.cache_clear()
    container.freight_watch.cache_clear()
    container._forecasts.cache_clear()
    container.official_warnings.cache_clear()


class SecureClient(Client):
    """Always on HTTPS, since production redirects plain HTTP."""

    def generic(self, *args, **kwargs):
        return super().generic(*args, **(kwargs | {"secure": True}))


@pytest.fixture
def api():
    return SecureClient(headers={"accept": "application/json"})


@pytest.fixture
def trip():
    tomorrow = datetime.now(UTC) + timedelta(days=1)
    return {
        "origin": {"lat": CHICAGO.lat, "lon": CHICAGO.lon},
        "destination": {"lat": DENVER.lat, "lon": DENVER.lon},
        "departure": f"{tomorrow:%Y-%m-%dT08:00}",
        "load_lb": 42_000,
        "interval_miles": 50,
    }


@pytest.fixture
def three_routes(upstream):
    """Valhalla offers a fast central route and slower ones to the south and north."""
    return upstream.post("https://valhalla.test/route").respond(
        json=fakes.valhalla_answer(
            fakes.valhalla_trip(fakes.road(CHICAGO, OMAHA, DENVER), 60, "I 80 West"),
            fakes.valhalla_trip(fakes.road(CHICAGO, KANSAS_CITY, DENVER), 58, "I 70 West"),
            fakes.valhalla_trip(fakes.road(CHICAGO, SIOUX_FALLS, DENVER), 57, "I 90 West"),
        )
    )


@pytest.fixture
def windy_nebraska(upstream):
    """38 mph around Omaha and calm everywhere else."""

    def wind(lat: float, lon: float) -> float:
        return 38 if 40.7 < lat < 42 and -98.5 < lon < -94 else 8

    return upstream.get("https://open-meteo.test/v1/forecast").mock(
        side_effect=lambda request: fakes.open_meteo(request, wind=wind)
    )
