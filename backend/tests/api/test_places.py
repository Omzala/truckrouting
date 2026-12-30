def test_search_returns_labelled_places(api, upstream):
    upstream.get("https://photon.test/api/").respond(
        json={
            "features": [
                {
                    "geometry": {"coordinates": [-96.797, 32.7763]},
                    "properties": {
                        "name": "Dallas",
                        "type": "city",
                        "state": "Texas",
                        "countrycode": "US",
                    },
                }
            ]
            * 2  # the same town twice, as a point and as an area
        }
    )
    response = api.get("/api/v1/places/", {"q": "Dallas"})
    assert response.json() == {
        "places": [
            {
                "label": "Dallas, TX",
                "detail": "United States",
                "lat": 32.7763,
                "lon": -96.797,
                "timezone": "America/Chicago",
            }
        ]
    }


def test_falls_back_when_the_first_geocoder_is_down(api, upstream):
    upstream.get(host="photon.test").respond(503)
    upstream.get(host="geocoding.test").respond(json={"results": []})
    assert api.get("/api/v1/places/", {"q": "Nowhere"}).json() == {"places": []}


def test_current_position_is_named_without_telling_a_third_party(api, upstream):
    response = api.get("/api/v1/places/nearby/", {"lat": 41.79, "lon": -107.24})
    (place,) = response.json()["places"]
    assert place["label"] == "Near Rawlins, WY"
    assert place["timezone"] == "America/Denver"
    assert not upstream.calls


def test_search_text_has_limits(api, upstream):
    for text in ("", "a", "x" * 121):
        assert api.get("/api/v1/places/", {"q": text}).status_code == 400
    assert not upstream.calls
