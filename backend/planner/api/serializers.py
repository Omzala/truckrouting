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
from planner.services.trip_planner import Trip

# Forecasts run 16 days ahead. A week leaves room for the longest trip, its rest stops, and the
# "leave later" comparison.
MAX_DAYS_AHEAD = 7
MAX_LOAD_LB = 80_000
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
            return datetime.fromisoformat(data)
        except (TypeError, ValueError) as error:
            raise serializers.ValidationError(self.error_messages["invalid"]) from error

    def to_representation(self, value: datetime) -> str:
        return value.isoformat()


class PositionSerializer(StrictSerializer):
    """A place in North America."""

    lat = DegreesField(min_value=14, max_value=72)
    lon = DegreesField(min_value=-170, max_value=-50)

    def validate(self, attrs: dict[str, float]) -> Coordinate:
        return Coordinate(attrs["lat"], attrs["lon"])


class TripSerializer(StrictSerializer):
    origin = PositionSerializer()
    destination = PositionSerializer()
    departure = LocalTimeField()
    load_lb = serializers.IntegerField(min_value=1, max_value=MAX_LOAD_LB)
    interval_miles = serializers.ChoiceField(choices=INTERVALS_MILES, default=25)
    rest_breaks = serializers.BooleanField(default=True)
    storm_drill = serializers.BooleanField(default=False)

    def validate(self, attrs: dict[str, Any]) -> Trip:
        if distance_miles(attrs["origin"], attrs["destination"]) < MIN_TRIP_MILES:
            raise serializers.ValidationError(
                {"destination": ["Pick a destination at least a mile from the origin."]}
            )
        attrs["departure"] = _checked_departure(attrs["departure"], attrs["origin"])
        return Trip(**attrs)


class PlaceQuerySerializer(StrictSerializer):
    q = serializers.CharField(min_length=2, max_length=120)


class CorridorQuerySerializer(StrictSerializer):
    token = serializers.CharField(max_length=6_000)


def _checked_departure(departure: datetime, origin: Coordinate) -> datetime:
    if departure.tzinfo is None:
        departure = departure.replace(tzinfo=ZoneInfo(timezone_at(origin)))
    departure = departure.astimezone(UTC)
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
