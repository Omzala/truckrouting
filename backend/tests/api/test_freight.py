from planner.domain.risk import RiskLevel
from tests import fakes

FREIGHT = "/api/v1/freight/"
FORECAST = "https://open-meteo.test/v1/forecast"


def test_puts_the_roughest_corridor_first(api, upstream):
    """50 mph in Wyoming and calm everywhere else."""

    def wind(lat: float, lon: float) -> float:
        return 50 if 41 < lat < 42 and -108 < lon < -105 else 10

    upstream.get(FORECAST).mock(side_effect=lambda request: fakes.open_meteo(request, wind=wind))
    response = api.get(FREIGHT)
    assert response.status_code == 200
    outlook = response.json()

    roughest, *others = outlook["corridors"]
    assert (roughest["highway"], roughest["area"]) == ("I-80", "Wyoming")
    assert roughest["worst"]["near"] in ("Rawlins, WY", "Laramie, WY")
    assert roughest["worst"]["time"] == outlook["start"]
    assert roughest["worst"]["risk"]["load_rule_applied"] is True  # 50 mph with a full trailer
    assert roughest["levels"] == ["no_travel"] * 25
    assert len(others) >= 10
    assert all(set(corridor["levels"]) == {"low"} for corridor in others)


def test_every_corridor_can_be_planned_as_a_trip(api, upstream):
    upstream.get(FORECAST).mock(side_effect=fakes.open_meteo)
    levels = {level.slug for level in RiskLevel}
    for corridor in api.get(FREIGHT).json()["corridors"]:
        assert corridor["geometry"]
        assert set(corridor["levels"]) <= levels
        for end in ("origin", "destination"):
            assert corridor[end]["label"]
            assert corridor[end]["timezone"].startswith("America/")


def test_is_shared_between_visitors_and_asks_for_few_places(api, upstream):
    """Every place counts towards a free allowance that planning trips needs more."""
    route = upstream.get(FORECAST).mock(side_effect=fakes.open_meteo)
    response = api.get(FREIGHT)
    assert "s-maxage=3600" in response["Cache-Control"]
    api.get(FREIGHT)
    assert route.call_count == 1
    assert len(route.calls.last.request.url.params["latitude"].split(",")) <= 65


def test_says_so_when_there_is_no_weather(api, upstream):
    upstream.get(host="open-meteo.test").respond(429)
    upstream.get(host="met-norway.test").respond(500)
    response = api.get(FREIGHT)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"
    assert "public" not in response.get("Cache-Control", "")
