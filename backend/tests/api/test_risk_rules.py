def test_rules_match_the_brief(api):
    rules = api.get("/api/v1/risk-rules/").json()

    def starts(condition):
        return [(t["level"], t["starts_at"]) for t in rules["thresholds"][condition]]

    assert starts("wind_mph") == [
        ("moderate", 25),
        ("high", 35),
        ("severe", 45),
        ("no_travel", 55),
    ]
    assert starts("rain_in_per_hr") == [
        ("moderate", 0.10),
        ("high", 0.25),
        ("severe", 0.50),
        ("no_travel", 1.00),
    ]
    assert starts("snow_in_per_hr") == [
        ("moderate", 0.5),
        ("high", 1.0),
        ("severe", 2.0),
        ("no_travel", 3.0),
    ]
    assert rules["load_rules"] == [
        {"above_lb": 30_000, "wind_level": "severe", "becomes": "no_travel"},
        {"above_lb": 40_000, "wind_level": "high", "becomes": "severe"},
    ]
