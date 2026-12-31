"""Distances, positions along a road, and the encoded polyline format."""

from __future__ import annotations

import math
from bisect import bisect_left, bisect_right
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from itertools import accumulate, pairwise
from typing import NamedTuple

EARTH_RADIUS_MILES = 3958.7613
METERS_PER_MILE = 1609.344
MILES_PER_DEGREE_LAT = math.radians(1) * EARTH_RADIUS_MILES

# Simplifying a road costs far less in short runs than in one pass over a cross-country route.
_SIMPLIFY_RUN = 256


class Coordinate(NamedTuple):
    lat: float
    lon: float


def distance_miles(a: Coordinate, b: Coordinate) -> float:
    """Great-circle distance between two places."""
    lat_a, lat_b = math.radians(a.lat), math.radians(b.lat)
    sin_dlat = math.sin((lat_b - lat_a) / 2)
    sin_dlon = math.sin(math.radians(b.lon - a.lon) / 2)
    h = sin_dlat * sin_dlat + math.cos(lat_a) * math.cos(lat_b) * sin_dlon * sin_dlon
    return 2 * EARTH_RADIUS_MILES * math.asin(math.sqrt(h))


def bearing_degrees(a: Coordinate, b: Coordinate) -> float:
    """Compass direction to set off in when travelling from `a` to `b`."""
    lat_a, lat_b = math.radians(a.lat), math.radians(b.lat)
    dlon = math.radians(b.lon - a.lon)
    east = math.sin(dlon) * math.cos(lat_b)
    north = math.cos(lat_a) * math.sin(lat_b) - math.sin(lat_a) * math.cos(lat_b) * math.cos(dlon)
    return math.degrees(math.atan2(east, north)) % 360


def travel(origin: Coordinate, bearing: float, miles: float) -> Coordinate:
    """The place reached by going `miles` from `origin` in a straight line."""
    angle = miles / EARTH_RADIUS_MILES
    heading, lat = math.radians(bearing), math.radians(origin.lat)
    new_lat = math.asin(
        math.sin(lat) * math.cos(angle) + math.cos(lat) * math.sin(angle) * math.cos(heading)
    )
    dlon = math.atan2(
        math.sin(heading) * math.sin(angle) * math.cos(lat),
        math.cos(angle) - math.sin(lat) * math.sin(new_lat),
    )
    return Coordinate(math.degrees(new_lat), origin.lon + math.degrees(dlon))


@dataclass(frozen=True, slots=True)
class Path:
    """A road as a line of points, each of which knows its distance from the start."""

    points: tuple[Coordinate, ...]
    mileposts: tuple[float, ...]

    @classmethod
    def through(cls, points: Iterable[Coordinate]) -> Path:
        points = tuple(points)
        gaps = (distance_miles(a, b) for a, b in pairwise(points))
        path = cls(points, tuple(accumulate(gaps, initial=0.0)))
        if not path.length:
            raise ValueError("A path needs at least two different points")
        return path

    @property
    def length(self) -> float:
        return self.mileposts[-1]

    def at(self, mile: float) -> Coordinate:
        """Position after `mile` miles, clamped to the ends of the path."""
        if mile <= 0:
            return self.points[0]
        if mile >= self.length:
            return self.points[-1]
        after = bisect_right(self.mileposts, mile)
        start, end = self.mileposts[after - 1], self.mileposts[after]
        share = (mile - start) / (end - start)
        a, b = self.points[after - 1], self.points[after]
        return Coordinate(a.lat + (b.lat - a.lat) * share, a.lon + (b.lon - a.lon) * share)

    def every(self, miles: float) -> list[Coordinate]:
        """Evenly spaced positions, always including both ends."""
        steps = max(1, math.ceil(self.length / miles))
        return [self.at(self.length * i / steps) for i in range(steps + 1)]

    def with_vertices_at(self, miles: Iterable[float]) -> Path:
        """The same path with a point placed at each of `miles`, so it can be cut there exactly."""
        extra = {m for m in miles if 0 < m < self.length} - set(self.mileposts)
        merged = sorted(
            [*zip(self.mileposts, self.points, strict=True), *((m, self.at(m)) for m in extra)]
        )
        return Path(tuple(p for _, p in merged), tuple(m for m, _ in merged))

    def index_at(self, mile: float) -> int:
        """Index of the vertex at `mile`. Pair with `with_vertices_at`."""
        return min(bisect_left(self.mileposts, min(mile, self.length)), len(self.points) - 1)

    def simplified(self, tolerance_miles: float) -> Path:
        """Drop points that sit within `tolerance_miles` of a straight line between neighbours.

        Mileposts are carried over from the full-detail path, so distances stay exact.
        """
        cos_lat = math.cos(math.radians(self.points[len(self.points) // 2].lat))
        flat = [
            (p.lon * MILES_PER_DEGREE_LAT * cos_lat, p.lat * MILES_PER_DEGREE_LAT)
            for p in self.points
        ]
        keep: set[int] = set()
        last = len(flat) - 1
        for start in range(0, last, _SIMPLIFY_RUN):
            keep |= _significant(flat, start, min(start + _SIMPLIFY_RUN, last), tolerance_miles)
        order = sorted(keep)
        return Path(tuple(self.points[i] for i in order), tuple(self.mileposts[i] for i in order))


def heading_at(path: Path, mile: float) -> float:
    """Compass direction of a road around `mile`, looking ahead.

    Measured over two miles, so that one bend or an exit ramp does not decide it.
    """
    span = min(2.0, path.length)
    start = min(max(mile - span / 2, 0.0), path.length - span)
    return bearing_degrees(path.at(start), path.at(start + span))


def _significant(
    flat: Sequence[tuple[float, float]], first: int, last: int, tolerance: float
) -> set[int]:
    """Douglas-Peucker: indices needed to stay within `tolerance` of the original line."""
    keep = {first, last}
    pending = [(first, last)]
    while pending:
        start, end = pending.pop()
        if end - start < 2:
            continue
        (ax, ay), (bx, by) = flat[start], flat[end]
        dx, dy = bx - ax, by - ay
        length_sq = dx * dx + dy * dy
        worst, worst_at = tolerance * tolerance, -1
        for i in range(start + 1, end):
            px, py = flat[i][0] - ax, flat[i][1] - ay
            if length_sq:
                along = max(0.0, min(1.0, (px * dx + py * dy) / length_sq))
                px, py = px - along * dx, py - along * dy
            off_sq = px * px + py * py
            if off_sq > worst:
                worst, worst_at = off_sq, i
        if worst_at >= 0:
            keep.add(worst_at)
            pending += [(start, worst_at), (worst_at, end)]
    return keep


def decode_polyline(encoded: str, precision: int) -> list[Coordinate]:
    """Read Google's encoded polyline format. `precision` is its number of decimal places."""
    scale = 10**precision
    deltas: list[int] = []
    value = shift = 0
    for char in encoded:
        chunk = ord(char) - 63
        value |= (chunk & 0x1F) << shift
        if chunk >= 0x20:
            shift += 5
            continue
        deltas.append(~(value >> 1) if value & 1 else value >> 1)
        value = shift = 0

    points: list[Coordinate] = []
    lat = lon = 0
    for dlat, dlon in zip(deltas[::2], deltas[1::2], strict=True):
        lat += dlat
        lon += dlon
        points.append(Coordinate(lat / scale, lon / scale))
    return points


def encode_polyline(points: Iterable[Coordinate], precision: int) -> str:
    """Write Google's encoded polyline format, roughly a tenth the size of a JSON array."""
    scale = 10**precision
    out: list[str] = []
    previous = (0, 0)
    for point in points:
        current = (round(point.lat * scale), round(point.lon * scale))
        for now, before in zip(current, previous, strict=True):
            delta = now - before
            value = ~(delta << 1) if delta < 0 else delta << 1
            while value >= 0x20:
                out.append(chr((0x20 | (value & 0x1F)) + 63))
                value >>= 5
            out.append(chr(value + 63))
        previous = current
    return "".join(out)
