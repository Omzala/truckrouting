"""When the truck gets where, including the rest a driver must legally take.

US hours-of-service rules for property-carrying drivers (49 CFR 395.3):

* a 30-minute break is due after 8 hours of driving,
* after 11 hours of driving the driver must take 10 consecutive hours off duty, and
* so they must 14 hours after a shift began, however much of it was spent waiting.

A 1,000-mile trip therefore takes about 27 hours, not 17. Ignoring that would look up the weather
at the wrong time for everything after the first day, so rest is part of the ETA. A driver can start
rested or in the middle of a shift, and team drivers can switch rest off.

A driver can also plan a stop of their own, such as waiting for a storm to pass. The rules count it:
any stop of 30 minutes is a break, and 10 hours off duty is a full rest, whenever it is taken. A
shorter wait does not stop the 14-hour clock.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

HOUR = 3600.0
BREAK_AFTER_DRIVING = 8 * HOUR
BREAK_LENGTH = 0.5 * HOUR
SHIFT_DRIVING_LIMIT = 11 * HOUR
SHIFT_LENGTH_LIMIT = 14 * HOUR
OFF_DUTY_LENGTH = 10 * HOUR


class RestKind(StrEnum):
    BREAK = "break"
    OFF_DUTY = "off_duty"
    WAIT = "wait"
    """A planned stop that is too short to count as a night's rest."""


@dataclass(frozen=True, slots=True)
class Rest:
    kind: RestKind
    after_driving: float
    """Seconds of driving completed when the rest begins."""
    length: float
    is_planned: bool = False
    """Chosen by the driver, and not only required by the rules."""


@dataclass(frozen=True, slots=True)
class PlannedStop:
    after_driving: float
    length: float


@dataclass(frozen=True, slots=True)
class Shift:
    """What the driver has done since their last ten hours off, before this trip."""

    driven: float = 0.0
    waited: float = 0.0
    """Time since then that was not spent driving, apart from the break that is due after 8 hours.
    It uses up the 14 hours all the same."""

    def after_waiting(self, seconds: float) -> Shift:
        """The shift of a driver who leaves later. Someone rested stays rested."""
        if self.driven == 0 or seconds >= OFF_DUTY_LENGTH:
            return RESTED
        return Shift(self.driven, self.waited + seconds)


RESTED = Shift()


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

    def driving(self, elapsed: float) -> float:
        """The other way around: seconds of driving done, `elapsed` seconds after departure."""
        resting = 0.0
        for rest in self.rests:
            begins = rest.after_driving + resting
            if elapsed <= begins:
                break
            if elapsed < begins + rest.length:
                return rest.after_driving
            resting += rest.length
        return min(elapsed - resting, self.drive_seconds)


def build_schedule(
    drive_seconds: float,
    *,
    with_rests: bool,
    stop: PlannedStop | None = None,
    shift: Shift = RESTED,
) -> Schedule:
    return Schedule(drive_seconds, tuple(_rests(drive_seconds, with_rests, stop, shift)))


def _rests(
    drive_seconds: float, with_rests: bool, stop: PlannedStop | None, shift: Shift
) -> list[Rest]:
    rests: list[Rest] = []
    driven = 0.0
    # Both are places on the road, in seconds of driving. Before the trip, they are negative.
    shift_start = last_break = -shift.driven
    waited = shift.waited  # breaks and waits since the shift began
    if shift.driven > BREAK_AFTER_DRIVING:
        # Nobody may get this far without a break, so there has been one, at the last moment.
        last_break += BREAK_AFTER_DRIVING
        waited += BREAK_LENGTH
    while True:
        # Where several are due at the same place, the first one here covers the others.
        due = []
        if stop and not any(rest.is_planned for rest in rests):
            is_night = stop.length >= OFF_DUTY_LENGTH
            kind = RestKind.OFF_DUTY if is_night else RestKind.WAIT
            due.append(Rest(kind, stop.after_driving, stop.length, is_planned=True))
        if with_rests:
            limit = min(SHIFT_DRIVING_LIMIT, SHIFT_LENGTH_LIMIT - waited)
            due += [
                Rest(RestKind.OFF_DUTY, max(driven, shift_start + limit), OFF_DUTY_LENGTH),
                Rest(RestKind.BREAK, last_break + BREAK_AFTER_DRIVING, BREAK_LENGTH),
            ]
        rest = min(due, key=lambda rest: rest.after_driving, default=None)
        if rest is None or rest.after_driving >= drive_seconds:
            return rests

        rests.append(rest)
        driven = rest.after_driving
        waited += rest.length
        if rest.length >= BREAK_LENGTH:
            last_break = driven
        if rest.length >= OFF_DUTY_LENGTH:
            shift_start, waited = driven, 0.0
