"""A drivable route, in the form the rest of the app needs it."""

from __future__ import annotations

from bisect import bisect_right
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from planner.domain.geo import Path


@dataclass(frozen=True, slots=True)
class DriveClock:
    """Driving time as a function of distance along the route.

    Built from the time the routing service gives for each section of road, so a slow mountain
    pass and a fast interstate keep their own speeds. Using the trip's average speed instead would
    put every ETA between them wrong.
    """

    miles: tuple[float, ...]
    seconds: tuple[float, ...]

    @classmethod
    def from_sections(cls, sections: Iterable[tuple[float, float]]) -> DriveClock:
        """Build from `(mile where the section ends, seconds it takes)` pairs."""
        miles, seconds = [0.0], [0.0]
        for end_mile, duration in sections:
            if end_mile <= miles[-1]:
                seconds[-1] += duration  # a zero-length section, such as waiting at a junction
                continue
            miles.append(end_mile)
            seconds.append(seconds[-1] + duration)
        return cls(tuple(miles), tuple(seconds))

    @property
    def total_seconds(self) -> float:
        return self.seconds[-1]

    def seconds_at(self, mile: float) -> float:
        return _interpolate(mile, self.miles, self.seconds)

    def mile_at(self, seconds: float) -> float:
        return _interpolate(seconds, self.seconds, self.miles)


@dataclass(frozen=True, slots=True)
class Route:
    path: Path
    clock: DriveClock
    highways: tuple[str, ...]

    @property
    def miles(self) -> float:
        return self.path.length

    @property
    def drive_seconds(self) -> float:
        return self.clock.total_seconds


def _interpolate(x: float, xs: Sequence[float], ys: Sequence[float]) -> float:
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    after = bisect_right(xs, x)
    x0, x1, y0, y1 = xs[after - 1], xs[after], ys[after - 1], ys[after]
    return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
