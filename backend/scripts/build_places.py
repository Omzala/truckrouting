"""Rebuild planner/data/places.csv, the list of towns used to name checkpoints.

    uv run --with geonamescache scripts/build_places.py

Source: GeoNames (https://www.geonames.org), licensed CC BY 4.0. Bundling a small extract means that
"near Rawlins, WY" costs no network call, however many checkpoints a trip has.
"""

import csv
import math
from pathlib import Path

from geonamescache import GeonamesCache

OUTPUT = Path(__file__).parent.parent / "planner" / "data" / "places.csv"
# Small towns matter on empty western interstates. Mexico is only here for border crossings.
MIN_POPULATION = {"US": 1_000, "CA": 1_000, "MX": 15_000}

# GeoNames numbers Canada's provinces instead of using their postal codes.
PROVINCES = {
    "01": "AB", "02": "BC", "03": "MB", "04": "NB", "05": "NL", "07": "NS", "08": "ON",
    "09": "PE", "10": "QC", "11": "SK", "12": "YT", "13": "NT", "14": "NU",
}  # fmt: skip


def region(city: dict) -> str:
    match city["countrycode"]:
        case "CA":
            return PROVINCES[city["admin1code"]]
        case "MX":
            return "MX"
        case _:
            return city["admin1code"]


def main() -> None:
    cities = GeonamesCache(min_city_population=min(MIN_POPULATION.values())).get_cities().values()
    rows = sorted(
        (c["name"], region(c), round(c["latitude"], 3), round(c["longitude"], 3), c["population"])
        for c in cities
        if c["population"] >= MIN_POPULATION.get(c["countrycode"], math.inf)
    )
    with OUTPUT.open("w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(("name", "region", "lat", "lon", "population"))
        writer.writerows(rows)
    print(f"{len(rows):,} places written to {OUTPUT}")


if __name__ == "__main__":
    main()
