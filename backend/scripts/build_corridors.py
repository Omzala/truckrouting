"""Rebuild planner/data/freight_corridors.json, the highways on the start page.

    DJANGO_DEBUG=1 uv run scripts/build_corridors.py

Asks Valhalla for the truck route between two cities on each corridor, and keeps a simple outline of
it. These roads do not move, so the app does not look them up again.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

import django  # noqa: E402

django.setup()

from django.conf import settings  # noqa: E402

from planner.domain.geo import encode_polyline  # noqa: E402
from planner.domain.places import PlaceMatch, find_towns  # noqa: E402
from planner.domain.trucks import Truck  # noqa: E402
from planner.providers.http import JsonClient  # noqa: E402
from planner.providers.routing.valhalla import Valhalla  # noqa: E402

OUTPUT = ROOT / "planner" / "data" / "freight_corridors.json"

# Busy truck routes that together cross most of the country's bad weather: mountain passes, windy
# plains, and the snow belt of the Great Lakes. The towns after the two ends are where the weather
# is checked. They are few and well chosen, because the free weather service counts every place.
CORRIDORS = [
    ("I-80", "Sierra Nevada", "Sacramento, CA", "Salt Lake City, UT",
     ["Colfax, CA", "Truckee, CA", "Winnemucca, NV", "Elko, NV", "Grantsville, UT"]),
    ("I-80", "Wyoming", "Salt Lake City, UT", "Cheyenne, WY",
     ["Evanston, WY", "Rock Springs, WY", "Rawlins, WY", "Laramie, WY"]),
    ("I-80", "Midwest", "Omaha, NE", "Chicago, IL",
     ["Omaha, NE", "Des Moines, IA", "Davenport, IA", "Joliet, IL"]),
    ("I-70", "Rocky Mountains", "Denver, CO", "Grand Junction, CO",
     ["Idaho Springs, CO", "Silverthorne, CO", "Vail, CO", "Glenwood Springs, CO"]),
    ("I-90", "Northern Rockies", "Seattle, WA", "Billings, MT",
     ["North Bend, WA", "Spokane, WA", "Missoula, MT", "Butte, MT", "Bozeman, MT"]),
    ("I-84", "Columbia Gorge", "Portland, OR", "Boise, ID",
     ["Hood River, OR", "Pendleton, OR", "La Grande, OR", "Ontario, OR"]),
    ("I-5", "Siskiyou Pass", "Redding, CA", "Portland, OR",
     ["Mount Shasta, CA", "Yreka, CA", "Ashland, OR", "Roseburg, OR"]),
    ("I-40", "High desert", "Barstow, CA", "Albuquerque, NM",
     ["Kingman, AZ", "Flagstaff, AZ", "Winslow, AZ", "Gallup, NM"]),
    ("I-94", "Northern plains", "Minneapolis, MN", "Bismarck, ND",
     ["Saint Cloud, MN", "Fargo, ND", "Jamestown, ND", "Bismarck, ND"]),
    ("I-35", "Southern plains", "Kansas City, MO", "Dallas, TX",
     ["Emporia, KS", "Wichita, KS", "Oklahoma City, OK", "Denton, TX"]),
    ("I-10", "Gulf Coast", "Houston, TX", "Tallahassee, FL",
     ["Beaumont, TX", "Lafayette, LA", "Slidell, LA", "Mobile, AL", "Crestview, FL"]),
    ("I-90", "Lake Erie snow belt", "Cleveland, OH", "Albany, NY",
     ["Erie, PA", "Buffalo, NY", "Batavia, NY", "Syracuse, NY"]),
    ("I-81", "Appalachians", "Harrisburg, PA", "Knoxville, TN",
     ["Hagerstown, MD", "Harrisonburg, VA", "Roanoke, VA", "Wytheville, VA", "Bristol, TN"]),
    ("I-95", "Northeast", "Richmond, VA", "New York City, NY",
     ["Fredericksburg, VA", "Baltimore, MD", "Wilmington, DE", "Newark, NJ"]),
]  # fmt: skip
OUTLINE_MILES = 1.0


def town(name: str) -> PlaceMatch:
    best = next(iter(find_towns(name, 1)), None)
    if best is None or best.label != name:
        raise SystemExit(f"{name} is not on the list of towns")
    return best


def main() -> None:
    client = JsonClient(
        settings.VALHALLA_URL,
        user_agent=settings.UPSTREAM_USER_AGENT,
        requests_per_second=0.8,
        read_timeout=30,
    )
    corridors = []
    for highway, area, start, end, towns in CORRIDORS:
        origin, destination = town(start), town(end)
        routes = Valhalla(client).alternatives(origin.position, destination.position, Truck())
        route = next((r for r in routes if highway in r.highways), None)
        if route is None:
            raise SystemExit(f"No route from {start} to {end} follows {highway}")
        outline = route.path.simplified(OUTLINE_MILES)
        corridors.append(
            {
                "highway": highway,
                "area": area,
                "origin": [origin.label, *origin.position],
                "destination": [destination.label, *destination.position],
                "lookouts": [[name, *town(name).position] for name in towns],
                "miles": round(route.miles),
                "outline": encode_polyline(outline.points, 4),
            }
        )
        print(f"{highway} {area}: {route.miles:.0f} miles, {len(outline.points)} points")
    OUTPUT.write_text(json.dumps(corridors, indent=1) + "\n")


if __name__ == "__main__":
    main()
