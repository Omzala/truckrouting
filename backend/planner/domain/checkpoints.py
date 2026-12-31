"""Where weather is sampled, and which miles each sample speaks for."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
from itertools import pairwise

from planner.domain.geo import Coordinate
from planner.domain.routes import Route
from planner.domain.schedule import Schedule

INTERVALS_MILES = (10, 25, 50)

# A regular checkpoint this close to the destination would only repeat it.
_MIN_FINAL_GAP = 0.1


@dataclass(frozen=True, slots=True)
class Checkpoint:
    mile: float
    position: Coordinate
    driving: float
    """Seconds of driving to get here."""
    elapsed: float
    """Seconds from departure to arrival here, rest included."""


@dataclass(frozen=True, slots=True)
class Timetable:
    """A route with its checkpoints timed. Does not depend on the weather or departure time."""

    route: Route
    schedule: Schedule
    checkpoints: tuple[Checkpoint, ...]
    bounds: tuple[float, ...]
    """Miles where one checkpoint's stretch of road ends and the next begins."""

    def with_schedule(self, schedule: Schedule) -> Timetable:
        """The same road and checkpoints, with other rests on the way."""
        return replace(
            self,
            schedule=schedule,
            checkpoints=tuple(
                replace(c, elapsed=schedule.elapsed(c.driving)) for c in self.checkpoints
            ),
        )


def build_timetable(route: Route, schedule: Schedule, interval: int) -> Timetable:
    miles = checkpoint_miles(route.miles, interval)
    checkpoints = []
    for mile in miles:
        driving = route.clock.seconds_at(mile)
        checkpoints.append(
            Checkpoint(mile, route.path.at(mile), driving, schedule.elapsed(driving))
        )
    return Timetable(route, schedule, tuple(checkpoints), stretch_bounds(miles))


def checkpoint_miles(length: float, interval: int) -> tuple[float, ...]:
    """The origin, every `interval` miles, and the destination."""
    miles = [float(m) for m in range(0, int(length) + 1, interval)]
    if len(miles) > 1 and length - miles[-1] < interval * _MIN_FINAL_GAP:
        miles.pop()
    return (*miles, length)


def stretch_bounds(miles: Sequence[float]) -> tuple[float, ...]:
    """Split the road halfway between neighbouring checkpoints.

    Each checkpoint then speaks for the road nearest to it, and the stretches add up to exactly
    the length of the route.
    """
    return (miles[0], *((a + b) / 2 for a, b in pairwise(miles)), miles[-1])
