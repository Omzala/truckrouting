"""Checks everything a client sends before any of it is used."""

from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta
from typing import Any, ClassVar
from zoneinfo import ZoneInfo

from rest_framework import serializers

from planner.domain.checkpoints import INTERVALS_MILES
from planner.domain.geo import Coordinate, distance_miles
from planner.domain.places import timezone_at
from planner.domain.schedule import HOUR, SHIFT_DRIVING_LIMIT, SHIFT_LENGTH_LIMIT, Shift
from planner.domain.stopover import WAIT_HOURS
from planner.domain.trucks import STANDARD_HEIGHT_FT, Truck
from planner.services.trip_planner import ROUTE_IDS, Trip, TripStop

# Forecasts run 16 days ahead. A week leaves room for the longest trip, its rest stops, and the
# "leave later" comparison.
MAX_DAYS_AHEAD = 7
MAX_LOAD_LB = 80_000
# Between the lowest flatbed and the tallest trailer any state allows (Alaska, 15 feet).
MIN_HEIGHT_FT, MAX_HEIGHT_FT = 8, 15
MIN_TRIP_MILES = 1


class StrictSerializer(serializers.Serializer):
    """Rejects fields it does not know, so that a typo is an error and not silently ignored."""

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, dict) and (unknown := set(data) - set(self.fields)):
            raise serializers.ValidationError({name: ["Unknown field."] for name in unknown})
        return super().to_internal_value(data)


class DegreesField(serializers.FloatField):
    """A finite number in range. "nan" is a valid float that passes any min/max check."""

    def to_internal_value(self, data: Any) -> float:
        value: float = super().to_internal_value(data)
        if not math.isfinite(value):
            self.fail("invalid")
        return value


class LocalTimeField(serializers.Field):
    """An ISO 8601 date and time. Without an offset it means the clock on the wall at the origin."""

    default_error_messages: ClassVar = {"invalid": "Enter a date and time, like 2026-12-30T08:00."}

    def to_internal_value(self, data: Any) -> datetime:
        try:
            moment = datetime.fromisoformat(data)
        except (TypeError, ValueError) as error:
            raise serializers.ValidationError(self.error_messages["invalid"]) from error
        # The first and last years that exist cannot be moved to another time zone.
        if not 2000 <= moment.year < 2200:
            self.fail("invalid")
        return moment

    def to_representation(self, value: datetime) -> str:
        return value.isoformat()


class PositionSerializer(StrictSerializer):
    """A place in North America."""

    lat = DegreesField(min_value=14, max_value=72)
    lon = DegreesField(min_value=-170, max_value=-50)

    def validate(self, attrs: dict[str, float]) -> Coordinate:
        return Coordinate(attrs["lat"], attrs["lon"])


class StopSerializer(StrictSerializer):
    """A stop to let weather pass, on one of the routes of the trip."""

    route_id = serializers.ChoiceField(choices=list(ROUTE_IDS))
    mile = serializers.FloatField(min_value=1, max_value=5_000)
    hours = serializers.ChoiceField(choices=WAIT_HOURS)

    def validate(self, attrs: dict[str, Any]) -> TripStop:
        return TripStop(ROUTE_IDS.index(attrs["route_id"]), attrs["mile"], attrs["hours"])


class TripSerializer(StrictSerializer):
    origin = PositionSerializer()
    destination = PositionSerializer()
    departure = LocalTimeField()
    load_lb = serializers.IntegerField(min_value=1, max_value=MAX_LOAD_LB)
    interval_miles = serializers.ChoiceField(choices=INTERVALS_MILES, default=25)
    height_ft = serializers.FloatField(
        min_value=MIN_HEIGHT_FT, max_value=MAX_HEIGHT_FT, default=STANDARD_HEIGHT_FT
    )
    hazmat = serializers.BooleanField(default=False)
    rest_breaks = serializers.BooleanField(default=True)
    driven_hours = serializers.FloatField(
        min_value=0, max_value=SHIFT_DRIVING_LIMIT / HOUR, default=0
    )
    waited_hours = serializers.FloatField(
        min_value=0, max_value=SHIFT_LENGTH_LIMIT / HOUR, default=0
    )
    storm_drill = serializers.BooleanField(default=False)
    drill_departure = LocalTimeField(required=False, allow_null=True, default=None)
    stop = StopSerializer(required=False, allow_null=True, default=None)

    def validate(self, attrs: dict[str, Any]) -> Trip:
        if distance_miles(attrs["origin"], attrs["destination"]) < MIN_TRIP_MILES:
            raise serializers.ValidationError(
                {"destination": ["Pick a destination at least a mile from the origin."]}
            )
        attrs["departure"] = _checked_departure(attrs["departure"], attrs["origin"])
        if attrs["drill_departure"]:
            attrs["drill_departure"] = _checked_drill(attrs["drill_departure"], attrs)
        truck = Truck(attrs.pop("load_lb"), attrs.pop("height_ft"), attrs.pop("hazmat"))
        shift = Shift(attrs.pop("driven_hours") * HOUR, attrs.pop("waited_hours") * HOUR)
        return Trip(truck=truck, shift=shift, **attrs)


class PlaceQuerySerializer(StrictSerializer):
    q = serializers.CharField(min_length=2, max_length=120)


class TokenQuerySerializer(StrictSerializer):
    token = serializers.CharField(max_length=6_000)


def _in_utc(moment: datetime, origin: Coordinate) -> datetime:
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=ZoneInfo(timezone_at(origin)))
    return moment.astimezone(UTC)


def _checked_drill(moment: datetime, attrs: dict[str, Any]) -> datetime:
    moment = _in_utc(moment, attrs["origin"])
    if abs(moment - attrs["departure"]) > timedelta(days=MAX_DAYS_AHEAD):
        raise serializers.ValidationError({"drill_departure": ["Too far from the departure."]})
    return moment


def _checked_departure(departure: datetime, origin: Coordinate) -> datetime:
    departure = _in_utc(departure, origin)
    now = datetime.now(UTC)
    # An hour of slack, for a form that was left open for a while.
    if departure < now - timedelta(hours=1):
        raise serializers.ValidationError({"departure": ["This time has already passed."]})
    if departure > now + timedelta(days=MAX_DAYS_AHEAD):
        raise serializers.ValidationError(
            {
                "departure": [
                    f"Forecasts only reach {MAX_DAYS_AHEAD} days ahead. Pick a sooner time."
                ]
            }
        )
    return departure
