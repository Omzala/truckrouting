"""Official weather warnings, matched to the time a truck gets there.

A warning that ends an hour before the truck arrives is good news, and one that starts just after it
has passed does not matter at all. So each is compared with the truck's own timetable.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import NamedTuple

from planner.domain.geo import Coordinate


class Severity(StrEnum):
    """As the National Weather Service rates it, from worst to mildest."""

    EXTREME = "extreme"
    SEVERE = "severe"
    MODERATE = "moderate"
    MINOR = "minor"
    UNKNOWN = "unknown"


@dataclass(frozen=True, slots=True)
class OfficialWarning:
    event: str
    """Such as "Winter Storm Warning"."""
    severity: Severity
    starts: datetime
    ends: datetime
    office: str
    """Who issued it, such as "NWS Reno NV"."""


class Waypost(NamedTuple):
    """A point on a route where warnings are looked up, with the time the truck passes it."""

    position: Coordinate
    mile: float
    eta: datetime


@dataclass(frozen=True, slots=True)
class WarningOnRoute:
    warning: OfficialWarning
    first: Waypost
    last: Waypost
    is_met: bool
    """Whether the truck is there while it is in force."""


def warnings_on_route(
    wayposts: Sequence[Waypost], found: Sequence[Sequence[OfficialWarning]]
) -> list[WarningOnRoute]:
    """Merge what applies at each waypost into stretches of road, in driving order.

    Neighbouring counties often have the same warning from the same office, with their own copy of
    it. A driver wants to know from where to where.
    """
    stretches: list[WarningOnRoute] = []
    open_stretches: dict[tuple[str, bool], int] = {}
    for waypost, warnings in zip(wayposts, found, strict=True):
        still_open: dict[tuple[str, bool], int] = {}
        for warning in _worst_of_each_kind(warnings):
            is_met = warning.starts <= waypost.eta <= warning.ends
            key = (warning.event, is_met)
            if key in open_stretches:
                index = open_stretches[key]
                stretches[index] = _extended(stretches[index], warning, waypost)
            else:
                index = len(stretches)
                stretches.append(WarningOnRoute(warning, waypost, waypost, is_met))
            still_open[key] = index
        open_stretches = still_open
    return stretches


def _worst_of_each_kind(warnings: Sequence[OfficialWarning]) -> list[OfficialWarning]:
    """One of each event. Offices sometimes have an old and an updated one out at the same time."""
    latest = {w.event: w for w in sorted(warnings, key=lambda w: w.ends)}
    return sorted(latest.values(), key=lambda w: (list(Severity).index(w.severity), w.event))


def _extended(stretch: WarningOnRoute, warning: OfficialWarning, to: Waypost) -> WarningOnRoute:
    merged = OfficialWarning(
        event=warning.event,
        severity=min(stretch.warning.severity, warning.severity, key=list(Severity).index),
        starts=min(stretch.warning.starts, warning.starts),
        ends=max(stretch.warning.ends, warning.ends),
        office=stretch.warning.office,
    )
    return WarningOnRoute(merged, stretch.first, to, stretch.is_met)
