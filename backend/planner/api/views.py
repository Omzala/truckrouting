"""The HTTP API. Views only translate: check the input, call a service, shape the answer."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.serializers import Serializer
from rest_framework.views import APIView

from planner.api import corridor_token, presenters, route_token
from planner.api.serializers import (
    PlaceQuerySerializer,
    PositionSerializer,
    TokenQuerySerializer,
    TripSerializer,
)
from planner.domain.places import PlaceMatch, nearest_town
from planner.services import container

PRIVATE = "private, max-age={}"


class RoutesView(APIView):
    """POST a trip, get its routes alone. The full plan reuses them, so asking costs no time."""

    throttle_scope = "routes"

    def post(self, request: Request) -> Response:
        trip = _checked(TripSerializer, request.data)
        found = container.trip_planner().routes(trip)
        return Response(presenters.routes(found), headers={"Cache-Control": "no-store"})


class TripView(APIView):
    """POST a trip, get three assessed routes and a recommendation."""

    throttle_scope = "trips"

    def post(self, request: Request) -> Response:
        trip = _checked(TripSerializer, request.data)
        plan = container.trip_planner().plan(trip)
        # A plan says where a driver is going and when, so no cache may keep it.
        return Response(presenters.trip_plan(plan), headers={"Cache-Control": "no-store"})


class CorridorView(APIView):
    """GET the 0-48 hour forecast around the routes of a planned trip."""

    throttle_scope = "corridor"

    def get(self, request: Request) -> Response:
        query = _checked(TokenQuerySerializer, request.query_params.dict())
        corridor = corridor_token.redeem(query["token"])
        forecast = container.trip_planner().corridor_forecast(corridor)
        return Response(
            presenters.corridor_forecast(forecast),
            headers={"Cache-Control": PRIVATE.format(15 * 60)},
        )


class WarningsView(APIView):
    """GET the official weather warnings along a planned route, for when the truck passes."""

    throttle_scope = "warnings"

    def get(self, request: Request) -> Response:
        query = _checked(TokenQuerySerializer, request.query_params.dict())
        warnings = container.official_warnings().along(route_token.redeem(query["token"]))
        return Response(
            presenters.route_warnings(warnings),
            headers={"Cache-Control": PRIVATE.format(5 * 60)},
        )


class FreightView(APIView):
    """GET how rough the country's freight corridors will be in the next day."""

    throttle_scope = "freight"

    def get(self, request: Request) -> Response:
        outlook = container.freight_watch().outlook(datetime.now(UTC))
        # The same for everyone, so one answer an hour serves every visitor of the start page.
        return Response(
            presenters.freight_outlook(outlook),
            headers={"Cache-Control": "public, max-age=600, s-maxage=3600"},
        )


class PlaceSearchView(APIView):
    """GET places that match what the driver has typed so far."""

    throttle_scope = "places"

    def get(self, request: Request) -> Response:
        query = _checked(PlaceQuerySerializer, request.query_params.dict())
        matches = container.place_search().search(query["q"])
        return Response(
            presenters.places(matches), headers={"Cache-Control": PRIVATE.format(24 * 60 * 60)}
        )


class NearbyPlaceView(APIView):
    """GET a name for the driver's current position. Looked up here, never sent to a third party."""

    throttle_scope = "places"

    def get(self, request: Request) -> Response:
        position = _checked(PositionSerializer, request.query_params.dict())
        town = nearest_town(position)
        here = PlaceMatch(f"Near {town}" if town else "My location", "Current position", position)
        return Response(presenters.places([here]), headers={"Cache-Control": "no-store"})


class RiskRulesView(APIView):
    """GET the thresholds and load rules that decide a risk level."""

    def get(self, request: Request) -> Response:
        return Response(presenters.risk_rules(), headers={"Cache-Control": "public, max-age=3600"})


class HealthView(APIView):
    """GET whether the server is up. Does not call any third party."""

    def get(self, request: Request) -> Response:
        return Response({"status": "ok"})


def _checked(serializer: type[Serializer], data: Any) -> Any:
    checked = serializer(data=data)
    checked.is_valid(raise_exception=True)
    return checked.validated_data
