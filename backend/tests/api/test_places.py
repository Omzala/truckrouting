PLACES = "/api/v1/places/"


def feature(name, lat, lon, **about):
    about = {"name": name, "countrycode": "US", "state": "Illinois", **about}
    return {"geometry": {"coordinates": [lon, lat]}, "properties": about}


def test_towns_are_found_without_asking_anyone(api, upstream):
    places = api.get(PLACES, {"q": "dallas"}).json()["places"]
    assert places[0] == {
        "label": "Dallas, TX",
        "detail": "Texas, United States",
        "lat": 32.783,
        "lon": -96.807,
        "timezone": "America/Chicago",
    }
    assert api.get(PLACES, {"q": "Rawlins, WY"}).json()["places"][0]["label"] == "Rawlins, WY"
    assert not upstream.calls


def test_addresses_come_from_the_geocoder(api, upstream):
    address = {"housenumber": "233", "street": "South Wacker Drive", "city": "Chicago"}
    found = feature(None, 41.8789, -87.6359, type="house", **address)
    route = upstream.get("https://photon.test/api/").respond(
        json={"features": [found, found]}  # the same place twice, as a point and as an area
    )
    for _ in range(2):
        places = api.get(PLACES, {"q": "233 South Wacker"}).json()["places"]
        assert [p["label"] for p in places] == ["233 South Wacker Drive, Chicago, IL"]
    assert route.call_count == 1  # the second search was answered from the cache


def test_towns_are_joined_by_other_places_with_that_name(api, upstream):
    upstream.get("https://photon.test/api/").respond(
        json={
            "features": [
                feature("Rawlins", 41.79, -107.24, type="city", state="Wyoming"),
                feature("Rawlins County", 39.79, -101.08, type="county", state="Kansas"),
            ]
        }
    )
    places = api.get(PLACES, {"q": "rawlins"}).json()["places"]
    assert [p["label"] for p in places] == ["Rawlins, WY", "Rawlins County, KS"]


def test_falls_back_when_the_first_geocoder_is_down(api, upstream):
    upstream.get(host="photon.test").respond(503)
    upstream.get(host="geocoding.test").respond(json={"results": []})
    assert api.get(PLACES, {"q": "Nowhereville"}).json() == {"places": []}


def test_towns_are_still_found_when_every_geocoder_is_down(api, upstream):
    upstream.get(host="photon.test").respond(503)
    upstream.get(host="geocoding.test").respond(503)
    assert api.get(PLACES, {"q": "rawlins"}).json()["places"][0]["label"] == "Rawlins, WY"
    assert api.get(PLACES, {"q": "Nowhereville"}).status_code == 503


def test_current_position_is_named_without_telling_a_third_party(api, upstream):
    response = api.get("/api/v1/places/nearby/", {"lat": 41.79, "lon": -107.24})
    (place,) = response.json()["places"]
    assert place["label"] == "Near Rawlins, WY"
    assert place["timezone"] == "America/Denver"
    assert not upstream.calls


def test_search_text_has_limits(api, upstream):
    for text in ("", "a", "x" * 121):
        assert api.get(PLACES, {"q": text}).status_code == 400
    assert not upstream.calls
