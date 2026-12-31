"""Stands in for every third-party service, for working offline and for end-to-end tests.

    uv run python -m tests.stub_upstreams        # listens on http://127.0.0.1:9000

Point the API at it with VALHALLA_URL, OPEN_METEO_URL, PHOTON_URL and NWS_URL. It answers in each
service's own format: three routes between any two places, a moving storm, the official warning
about it, and a handful of cities.
"""

from __future__ import annotations

import json
import math
import sys
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlparse

from planner.domain.geo import Coordinate, bearing_degrees, distance_miles, travel
from tests import fakes

# The weather is told from the hour this starts, so that a test sees the same storm at any time of
# day. By then the storm is eight hours into its crossing, and on its way to the fastest route.
STARTED = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
STORM_HEAD_START_HOURS = 8

CITIES = {
    "Chicago": (41.8756, -87.6244, "Illinois", "Cook County"),
    "Denver": (39.7392, -104.9849, "Colorado", "Denver County"),
    "Omaha": (41.2587, -95.9384, "Nebraska", "Douglas County"),
    "Kansas City": (39.1001, -94.5781, "Missouri", "Jackson County"),
    "Dallas": (32.7763, -96.7969, "Texas", "Dallas County"),
    "Atlanta": (33.7489, -84.3903, "Georgia", "Fulton County"),
    "Joliet": (41.5250, -88.0834, "Illinois", "Will County"),
}

# Real corridors for the trip that is demonstrated most, so that it looks like one.
CHICAGO_DENVER = {
    ("I 80 West", "I 76 West"): (62, [
        (41.52, -88.08), (41.36, -89.09), (41.55, -90.50), (41.69, -91.60), (41.65, -93.70),
        (41.50, -95.00), (41.22, -95.95), (40.82, -96.75), (40.83, -98.40), (40.67, -99.10),
        (41.11, -100.76), (40.97, -102.25), (40.62, -103.20), (40.26, -103.80),
    ]),
    ("I 55 South", "I 70 West"): (60, [
        (41.13, -88.42), (40.48, -88.99), (39.78, -89.65), (39.71, -91.40), (39.74, -92.45),
        (39.74, -94.24), (39.10, -94.60), (39.04, -95.70), (38.87, -97.60), (38.88, -99.30),
        (39.38, -101.05), (39.26, -103.68),
    ]),
    ("I 90 West", "US 20 West"): (55, [
        (42.27, -89.00), (42.50, -90.66), (42.50, -92.35), (42.45, -94.20), (42.45, -96.40),
        (42.02, -97.42), (42.45, -98.65), (42.87, -100.55), (42.10, -102.87), (41.14, -102.98),
        (41.13, -104.82), (40.58, -105.00),
    ]),
}  # fmt: skip


def routes(origin: Coordinate, destination: Coordinate) -> list[dict[str, Any]]:
    if distance_miles(origin, Coordinate(41.8756, -87.6244)) < 5 and (
        distance_miles(destination, Coordinate(39.7392, -104.9849)) < 5
    ):
        return [
            trip([origin, *(Coordinate(*p) for p in points), destination], mph, names)
            for names, (mph, points) in CHICAGO_DENVER.items()
        ]
    heading, direct = bearing_degrees(origin, destination), distance_miles(origin, destination)
    middle = travel(origin, heading, direct / 2)
    return [
        trip([origin, travel(middle, heading + 90, direct * side), destination], mph, [name])
        for side, mph, name in ((0.02, 62, "I 20 East"), (0.2, 60, "I 40 East"),
                                (-0.18, 58, "I 10 East"))
    ]  # fmt: skip


def trip(corners: list[Coordinate], mph: float, names: list[str] | tuple[str, ...]) -> dict:
    """A smooth, slightly winding road through `corners`."""
    points = []
    for i in range(len(corners) - 1):
        before, a, b, after = (corners[max(0, min(len(corners) - 1, i + k))] for k in (-1, 0, 1, 2))
        steps = max(4, round(distance_miles(a, b) / 1.5))
        for step in range(steps):
            t = step / steps
            lat, lon = (
                a[k] + 0.5 * t * (b[k] - before[k] + t * (2 * before[k] - 5 * a[k] + 4 * b[k]
                - after[k] + t * (3 * (a[k] - b[k]) + after[k] - before[k])))
                for k in (0, 1)
            )  # fmt: skip
            sway = 0.012 * math.sin(lon * 23) + 0.006 * math.sin(lon * 61)
            points.append(Coordinate(lat + sway * math.sin(math.pi * t) ** 2, lon))
    points.append(corners[-1])
    answer = fakes.valhalla_trip(points, mph, names[0])
    if len(names) > 1:  # split the single maneuver in two, to give the route a second highway
        maneuvers = answer["legs"][0]["maneuvers"]
        first, end = maneuvers[0], maneuvers[1]
        half = len(points) * 6 // 10
        share = half / (len(points) - 1)
        second = {
            **first,
            "begin_shape_index": half,
            "street_names": [names[1]],
            "time": first["time"] * (1 - share),
            "length": first["length"] * (1 - share),
        }
        first |= {
            "end_shape_index": half,
            "time": first["time"] * share,
            "length": first["length"] * share,
        }
        answer["legs"][0]["maneuvers"] = [first, second, end]
    return answer


def weather(lat: float, lon: float, moment: datetime) -> dict[str, float]:
    """Breezy plains, with a storm that crosses from Colorado to Lake Michigan every two days."""
    hours = STORM_HEAD_START_HOURS + (moment - STARTED) / timedelta(hours=1)
    along = (hours % 48) / 48
    storm = Coordinate(39.6 + 3.2 * along, -104 + 17 * along)
    strength = math.exp(-((distance_miles(Coordinate(lat, lon), storm) / 130) ** 2))
    breeze = 13 + 7 * math.sin(lat * 1.3 + hours / 9) + 5 * math.sin(lon * 0.7 - hours / 7)
    wet = strength**2
    return {
        "wind": max(1.0, breeze + 34 * strength),
        "wind_from": 250 + 80 * strength,
        "snow": 2.2 * wet if lat > storm.lat - 0.3 else 0.0,
        "rain": 0.55 * wet if lat <= storm.lat - 0.3 else 0.0,
        "visibility": 52_800 * (1 - 0.97 * wet),
        "temperature": 36 - 14 * strength,
    }


def forecast(params: dict[str, str]) -> list[dict[str, Any]] | dict[str, Any]:
    start = datetime.fromisoformat(params["start_hour"]).replace(tzinfo=UTC)
    end = datetime.fromisoformat(params["end_hour"]).replace(tzinfo=UTC)
    hours = [
        start + timedelta(hours=h) for h in range(int((end - start).total_seconds()) // 3600 + 1)
    ]
    answers = []
    for lat, lon in zip(params["latitude"].split(","), params["longitude"].split(","), strict=True):
        place = fakes.open_meteo_place(start, len(hours))
        readings = [weather(float(lat), float(lon), moment) for moment in hours]
        place["hourly"] |= {
            "wind_speed_10m": [round(r["wind"], 1) for r in readings],
            "wind_gusts_10m": [round(r["wind"] * 1.4, 1) for r in readings],
            "wind_direction_10m": [round(r["wind_from"]) for r in readings],
            "visibility": [round(r["visibility"]) for r in readings],
            "temperature_2m": [round(r["temperature"], 1) for r in readings],
            "rain": [round(r["rain"], 3) for r in readings],
            "snowfall": [round(r["snow"], 3) for r in readings],
        }
        answers.append(place)
    return answers if len(answers) > 1 else answers[0]


def warnings(lat: float, lon: float) -> dict[str, Any]:
    """A storm warning wherever it is about to snow hard, for as long as it does."""
    hours = [STARTED + timedelta(hours=hour) for hour in range(48)]
    snowy = [moment for moment in hours if weather(lat, lon, moment)["snow"] > 0.5]
    if not snowy:
        return fakes.nws_answer()
    return fakes.nws_answer(fakes.nws_alert(onset=snowy[0], ends=snowy[-1] + timedelta(hours=2)))


def search(text: str) -> dict[str, Any]:
    return {
        "features": [
            {
                "geometry": {"coordinates": [lon, lat]},
                "properties": {"name": name, "type": "city", "state": state, "county": county,
                               "countrycode": "US"},
            }
            for name, (lat, lon, state, county) in CITIES.items()
            if name.lower().startswith(text.lower().split(",")[0])
        ]
    }  # fmt: skip


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        url = urlparse(self.path)
        params = {name: values[0] for name, values in parse_qs(url.query).items()}
        if url.path == "/v1/forecast":
            self._answer(forecast(params))
        elif url.path == "/alerts/active":
            self._answer(warnings(*map(float, params["point"].split(","))))
        elif url.path == "/api/":
            self._answer(search(params["q"]))
        else:
            self._answer({"error": True}, 404)

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        ends = [Coordinate(stop["lat"], stop["lon"]) for stop in body["locations"]]
        self._answer(fakes.valhalla_answer(*routes(ends[0], ends[-1])))

    def _answer(self, content: Any, status: int = 200) -> None:
        body = json.dumps(content).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args: object) -> None:
        """Stay quiet."""


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 9000
    print(f"Stub services on http://127.0.0.1:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
