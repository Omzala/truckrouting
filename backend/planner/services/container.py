"""Builds the services from settings. The only place that knows which providers are in use."""

from __future__ import annotations

from functools import cache

from django.conf import settings

from planner.providers.alerts.national_weather_service import NationalWeatherService
from planner.providers.geocoding.open_meteo import OpenMeteoGeocoder
from planner.providers.geocoding.photon import Photon
from planner.providers.http import JsonClient
from planner.providers.routing.osrm import Osrm
from planner.providers.routing.valhalla import Valhalla
from planner.providers.weather import met_norway
from planner.providers.weather.met_norway import MetNorway
from planner.providers.weather.open_meteo import OpenMeteo
from planner.services.forecasts import ForecastService
from planner.services.freight_watch import FreightWatch
from planner.services.official_warnings import OfficialWarnings
from planner.services.place_search import PlaceSearch
from planner.services.route_finder import RouteFinder
from planner.services.trip_planner import TripPlanner


@cache
def trip_planner() -> TripPlanner:
    return TripPlanner(
        RouteFinder(
            [
                # Both are free public servers that ask for at most one request a second.
                Valhalla(
                    _client(
                        settings.VALHALLA_URL,
                        headers={"X-Client-Id": settings.UPSTREAM_CLIENT_ID},
                        requests_per_second=1,
                    )
                ),
                Osrm(_client(settings.OSRM_URL, requests_per_second=1)),
            ]
        ),
        _forecasts(),
    )


@cache
def freight_watch() -> FreightWatch:
    return FreightWatch(_forecasts())


@cache
def official_warnings() -> OfficialWarnings:
    return OfficialWarnings(NationalWeatherService(_client(settings.NWS_URL, read_timeout=8)))


@cache
def _forecasts() -> ForecastService:
    return ForecastService(
        [
            OpenMeteo(_client(settings.OPEN_METEO_URL), settings.OPEN_METEO_API_KEY),
            MetNorway(
                _client(
                    settings.MET_NORWAY_URL,
                    requests_per_second=met_norway.REQUESTS_PER_SECOND,
                )
            ),
        ]
    )


@cache
def place_search() -> PlaceSearch:
    return PlaceSearch(
        [
            Photon(_client(settings.PHOTON_URL, read_timeout=4)),
            OpenMeteoGeocoder(_client(settings.OPEN_METEO_GEOCODING_URL, read_timeout=4)),
        ]
    )


def _client(
    base_url: str,
    *,
    headers: dict[str, str] | None = None,
    requests_per_second: float | None = None,
    read_timeout: float = 12,
) -> JsonClient:
    return JsonClient(
        base_url,
        user_agent=settings.UPSTREAM_USER_AGENT,
        headers=headers,
        requests_per_second=requests_per_second,
        read_timeout=read_timeout,
    )
