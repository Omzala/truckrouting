"""When the truck gets where, including the rest a driver must legally take.

US hours-of-service rules for property-carrying drivers (49 CFR 395.3):

* a 30-minute break is due after 8 hours of driving, and
* after 11 hours of driving the driver must take 10 consecutive hours off duty.

A 1,000-mile trip therefore takes about 27 hours, not 17. Ignoring that would look up the weather
at the wrong time for everything after the first day, so rest is part of the ETA. The driver is
assumed to start fully rested, and team drivers can switch rest off.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

HOUR = 3600.0
BREAK_AFTER_DRIVING = 8 * HOUR
BREAK_LENGTH = 0.5 * HOUR
SHIFT_DRIVING_LIMIT = 11 * HOUR
OFF_DUTY_LENGTH = 10 * HOUR


class RestKind(StrEnum):
    BREAK = "break"
    OFF_DUTY = "off_duty"


@dataclass(frozen=True, slots=True)
class Rest:
    kind: RestKind
    after_driving: float
    """Seconds of driving completed when the rest begins."""
    length: float


@dataclass(frozen=True, slots=True)
class Schedule:
    """Turns driving time into time since departure."""

    drive_seconds: float
    rests: tuple[Rest, ...]

    @property
    def total_seconds(self) -> float:
        return self.elapsed(self.drive_seconds)

    @property
    def rest_seconds(self) -> float:
        return sum(rest.length for rest in self.rests)

    def elapsed(self, driving: float) -> float:
        """Time since departure on arriving at a point `driving` seconds of driving away.

        A rest that starts exactly there is still ahead of the driver, so it is not counted.
        """
        return driving + sum(r.length for r in self.rests if r.after_driving < driving)


def build_schedule(drive_seconds: float, *, with_rests: bool) -> Schedule:
    return Schedule(drive_seconds, tuple(_rests(drive_seconds)) if with_rests else ())


def _rests(drive_seconds: float) -> list[Rest]:
    rests: list[Rest] = []
    shift_start = 0.0
    while True:
        for kind, driven_this_shift, length in (
            (RestKind.BREAK, BREAK_AFTER_DRIVING, BREAK_LENGTH),
            (RestKind.OFF_DUTY, SHIFT_DRIVING_LIMIT, OFF_DUTY_LENGTH),
        ):
            begins = shift_start + driven_this_shift
            if begins >= drive_seconds:
                return rests
            rests.append(Rest(kind, begins, length))
        shift_start += SHIFT_DRIVING_LIMIT
