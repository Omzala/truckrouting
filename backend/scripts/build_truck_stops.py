"""Rebuild planner/data/truck_stops.csv, the places where a truck can park for a rest.

    uv run --with pyarrow scripts/build_truck_stops.py

Source: Overture Maps Foundation places (https://overturemaps.org), licensed CDLA-Permissive-2.0.
Overture publishes everything on Earth in one open data set. This reads only the parts that cover
the United States and southern Canada, which takes about two minutes.

The list is deliberately strict. A driver who is out of hours has no use for a guess, so a place
needs a name that says what it is, a fitting category, and a good confidence score.
"""

from __future__ import annotations

import csv
import math
import os
import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, NamedTuple

import pyarrow.compute as pc
import pyarrow.fs as fs
import pyarrow.parquet as pq

RELEASE = "2026-12-16.0"
PLACES = f"overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place"
OUTPUT = Path(__file__).parent.parent / "planner" / "data" / "truck_stops.csv"

WEST, SOUTH, EAST, NORTH = -125.0, 24.4, -66.0, 55.0
MIN_CONFIDENCE = 0.75
ROW_GROUPS_AT_ONCE = 12
COLUMNS = [
    "names.primary", "taxonomy.primary", "confidence", "operating_status", "bbox.xmin", "bbox.ymin",
    "addresses.list.element.country",
]  # fmt: skip

# Chains are listed under many spellings. The first match gives the name to show.
CHAINS = {
    "Love's Travel Stop": r"\blove'?s (travel|truck)",
    "Flying J Travel Center": r"\bflying j\b",
    "Pilot Travel Center": r"\bpilot (travel|truck)|^pilot$",
    "TA Express": r"\bta express",
    "TA Travel Center": r"\bta travel|travelcenters of america",
    "Petro Travel Center": r"\bpetro (travel|stopping|truck)",
    "Petro-Pass Truck Stop": r"petro-?pass",
    "Sapp Bros. Travel Center": r"sapp bros",
    "Road Ranger": r"road ranger",
    "Circle K Truck Stop": r"circle k.*truck stop",
}
TRUCK_STOP = r"truck ?stop|truck plaza|travel (center|plaza)\b|\biowa 80\b"
REST_AREA = r"\brest area\b|\bservice plaza\b|safety rest"
SELLS_FUEL = {
    "gas_station", "truck_gas_station", "truck_stop", "fueling_station", "rest_stop",
    "convenience_store", "travel_service", "travel_and_transportation", None,
}  # fmt: skip
IS_PUBLIC = {
    "community_and_government", "parking", "parking_lot", "public_restroom", "visitor_center",
    "travel_service", "rest_stop", "park", "travel_and_transportation", "government_office",
    "public_transit_facility_or_service", None,
}  # fmt: skip
# Businesses that share a truck stop's address and name.
NOT_THE_STOP = re.compile(
    r"restaurant|scale|tire|wash|repair|service center|truck care|\batm\b|casino|shower|lube|dealer"
    r"|laundr|cb shop|church|chapel|barber|subway|mcdonald|wendy|arby|denny|\bdeli\b|grill|pizza"
    r"|caf[eé]|motel|\binn\b|hotel|dog park|university|\bbus\b|airport|\brv\b|campground|towing"
    r"|insurance|parts|trucking|charging|petroleum|information|corporate|office|cardlock",
    re.IGNORECASE,
)


class Stop(NamedTuple):
    name: str
    kind: str
    lat: float
    lon: float


def main() -> None:
    s3 = fs.S3FileSystem(
        anonymous=True,
        region="us-west-2",
        proxy_options=os.environ.get("HTTPS_PROXY"),
        tls_ca_file_path=os.environ.get("SSL_CERT_FILE"),
        connect_timeout=10,
        request_timeout=60,
    )
    files = [f.path for f in s3.get_file_info(fs.FileSelector(PLACES)) if f.size]
    with ThreadPoolExecutor(12) as pool:
        nearby = pool.map(lambda path: (path, row_groups_in_area(s3, path)), files)
        parts = [
            (path, groups[i : i + ROW_GROUPS_AT_ONCE])
            for path, groups in nearby
            for i in range(0, len(groups), ROW_GROUPS_AT_ONCE)
        ]
        found = [stop for stops in pool.map(lambda part: read(s3, *part), parts) for stop in stops]

    stops = sorted(without_repeats(found))
    with OUTPUT.open("w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(Stop._fields)
        writer.writerows(stops)
    print(f"{len(stops):,} truck stops and rest areas written to {OUTPUT}")


def row_groups_in_area(s3: fs.S3FileSystem, path: str) -> list[int]:
    """Overture sorts its files by place, so most of each one can be skipped unread."""
    metadata = pq.ParquetFile(path, filesystem=s3).metadata
    first = metadata.row_group(0)
    column = {first.column(i).path_in_schema: i for i in range(first.num_columns)}
    groups = []
    for i in range(metadata.num_row_groups):
        x = metadata.row_group(i).column(column["bbox.xmin"]).statistics
        y = metadata.row_group(i).column(column["bbox.ymin"]).statistics
        if x.max >= WEST and x.min <= EAST and y.max >= SOUTH and y.min <= NORTH:
            groups.append(i)
    return groups


def read(s3: fs.S3FileSystem, path: str, groups: list[int]) -> list[Stop]:
    file = pq.ParquetFile(path, filesystem=s3)
    table = file.read_row_groups(groups, columns=COLUMNS, use_threads=False)  # we are a thread
    names = pc.struct_field(table["names"], "primary")
    pattern = "|".join([*CHAINS.values(), TRUCK_STOP, REST_AREA])
    may_fit = pc.match_substring_regex(names, pattern, ignore_case=True)
    rows = table.filter(pc.fill_null(may_fit, False)).to_pylist()
    return [stop for row in rows if (stop := to_stop(row))]


def to_stop(row: dict[str, Any]) -> Stop | None:
    # Phones and websites write the apostrophe of "Love's" in different ways.
    name = " ".join(row["names"]["primary"].replace("\u2019", "'").split())
    category = (row["taxonomy"] or {}).get("primary")
    lat, lon = round(row["bbox"]["ymin"], 4), round(row["bbox"]["xmin"], 4)
    country = ((row["addresses"] or [None])[0] or {}).get("country")
    is_usable = (
        country in ("US", "CA")
        and row["operating_status"] != "permanently_closed"
        and (row["confidence"] or 0) >= MIN_CONFIDENCE
        and SOUTH <= lat <= NORTH
        and WEST <= lon <= EAST
        and not NOT_THE_STOP.search(name)
    )
    if not is_usable:
        return None
    if category in SELLS_FUEL:
        for chain, spelling in CHAINS.items():
            if re.search(spelling, name, re.IGNORECASE):
                return Stop(chain, "truck_stop", lat, lon)
        if re.search(TRUCK_STOP, name, re.IGNORECASE):
            return Stop(tidy(name), "truck_stop", lat, lon)
    if category in IS_PUBLIC and re.search(REST_AREA, name, re.IGNORECASE):
        return Stop(tidy(name), "rest_area", lat, lon)
    return None


def tidy(name: str) -> str:
    """ "BIG TOP TRAVEL CENTER #12 - Valero" becomes "Big Top Travel Center"."""
    name = re.split(r"\s+[-\u2013|(#]|\s*[|(#]", name)[0].strip(" ,.-")
    if name.isupper() or name.islower():
        name = name.title().replace("'S", "'s")
    return name[:48].strip()


def without_repeats(stops: list[Stop]) -> list[Stop]:
    """One entry per place. The same stop is often listed by its fuel brand and by its diner."""
    kept: dict[tuple[int, int], list[Stop]] = defaultdict(list)
    # Chain names first, since they are the ones on the sign by the road.
    for stop in sorted(stops, key=lambda s: (s.name not in CHAINS, s)):
        row, column = round(stop.lat * 50), round(stop.lon * 50)
        near = [s for r in (-1, 0, 1) for c in (-1, 0, 1) for s in kept[row + r, column + c]]
        if not any(is_same_place(stop, other) for other in near):
            kept[row, column].append(stop)
    return [stop for square in kept.values() for stop in square]


def is_same_place(a: Stop, b: Stop) -> bool:
    miles = 69 * math.hypot(a.lat - b.lat, (a.lon - b.lon) * math.cos(math.radians(a.lat)))
    return miles < (0.6 if a.name == b.name else 0.15)


if __name__ == "__main__":
    main()
