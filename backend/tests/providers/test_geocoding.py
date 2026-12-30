from planner.providers.geocoding.open_meteo import OpenMeteoGeocoder
from planner.providers.geocoding.photon import Photon
from planner.providers.http import JsonClient


def feature(lon, lat, **properties):
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [lon, lat]},
        "properties": {"countrycode": "US", "state": "Illinois", **properties},
    }


def test_photon_labels_towns_and_addresses_the_way_drivers_write_them(upstream):
    upstream.get("https://photon.test/api/").respond(
        json={
            "features": [
                feature(-89.65, 39.8, name="Springfield", type="city", county="Sangamon County"),
                feature(
                    -87.64, 41.88, type="house", housenumber="233", street="South Wacker Drive",
                    city="Chicago", postcode="60606",
                ),
                feature(-88.1, 41.5, name="Pilot", type="house", street="Bluff Rd", city="Joliet"),
                feature(2.35, 48.85, name="Paris", type="city", countrycode="FR"),
            ]
        }
    )  # fmt: skip
    matches = Photon(JsonClient("https://photon.test", user_agent="tests")).search("spring")
    assert [(m.label, m.detail) for m in matches] == [
        ("Springfield, IL", "Sangamon County, United States"),
        ("233 South Wacker Drive, Chicago, IL", "60606, United States"),
        ("Pilot, Joliet, IL", "Bluff Rd, United States"),
    ]
    assert matches[0].position == (39.8, -89.65)


def test_backup_geocoder_searches_by_town_name_only(upstream):
    route = upstream.get("https://geocoding.test/v1/search").respond(
        json={
            "results": [
                {"name": "Dallas", "latitude": 32.78, "longitude": -96.81, "country_code": "US",
                 "admin1": "Texas", "admin2": "Dallas"},
                {"name": "Dallas", "latitude": 57.55, "longitude": -3.7, "country_code": "GB"},
            ]
        }
    )  # fmt: skip
    client = JsonClient("https://geocoding.test", user_agent="tests")
    (match,) = OpenMeteoGeocoder(client).search("Dallas, TX")
    assert route.calls.last.request.url.params["name"] == "Dallas"
    assert (match.label, match.detail) == ("Dallas, TX", "Dallas, United States")
