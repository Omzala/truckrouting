"""The security promises made in the README, as tests."""

import json
import re
from pathlib import Path

import pytest
from django.core import signing
from django.test import Client

from planner.services import container

HEALTH = "/api/v1/health/"


def test_browser_protections_are_on_every_answer(api):
    headers = api.get(HEALTH).headers
    csp = headers["Content-Security-Policy"]
    assert "default-src 'none'" in csp
    assert "script-src 'self'" in csp
    assert "unsafe" not in csp
    assert "frame-ancestors 'none'" in csp
    assert headers["Strict-Transport-Security"].startswith("max-age=31536000")
    assert headers["X-Content-Type-Options"] == "nosniff"
    assert headers["X-Frame-Options"] == "DENY"
    assert headers["Referrer-Policy"] == "no-referrer"
    assert headers["Cross-Origin-Opener-Policy"] == "same-origin"
    assert headers["Cross-Origin-Resource-Policy"] == "same-origin"
    assert "camera=()" in headers["Permissions-Policy"]
    assert "Set-Cookie" not in headers


def test_plain_http_is_redirected_to_https():
    response = Client().get(HEALTH)
    assert response.status_code == 301
    assert response["Location"].startswith("https://")


def test_other_hosts_are_refused(api):
    assert api.get(HEALTH, headers={"host": "evil.test"}).status_code == 400


def test_a_forged_or_altered_heatmap_token_is_refused(api, upstream):
    forged = signing.dumps({"grid": [], "cells": [1] * 5000}, key="guess", salt="haulcast.corridor")
    wrong_purpose = signing.dumps({"grid": []}, salt="something.else")
    for token in ("", "x", forged, wrong_purpose, "x" * 7_000):
        response = api.get("/api/v1/corridor/", {"token": token})
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_request"
    assert not upstream.calls


def test_rate_limit(api, trip):
    codes = [
        api.post("/api/v1/trips/", {}, content_type="application/json").status_code
        for _ in range(21)
    ]
    assert codes[:20] == [400] * 20
    assert codes[20] == 429


def test_rate_limit_cannot_be_dodged_with_a_made_up_address(api):
    """With no trusted proxy in front, X-Forwarded-For is just something the client typed."""
    codes = [
        api.post(
            "/api/v1/trips/",
            {},
            content_type="application/json",
            headers={"x-forwarded-for": f"10.0.0.{i}"},
        ).status_code
        for i in range(21)
    ]
    assert codes[20] == 429


def test_crashes_do_not_reveal_anything(api, trip, monkeypatch, caplog):
    def crash():
        raise RuntimeError("password is hunter2")

    monkeypatch.setattr(container, "trip_planner", crash)
    response = api.post("/api/v1/trips/", trip, content_type="application/json")
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "server_error"
    assert "hunter2" not in response.content.decode()
    assert "hunter2" in caplog.text  # but we can still find out what happened


@pytest.mark.parametrize(
    ("body", "status"),
    [
        ("{", 400),
        ("[]", 400),
        ('"text"', 400),
        ("null", 400),
        ('{"origin": {"lat": NaN, "lon": 1}}', 400),
        ("x" * 11_000, 413),
    ],
)
def test_malformed_bodies_get_a_clean_error(api, body, status):
    response = api.post("/api/v1/trips/", body, content_type="application/json")
    assert response.status_code == status
    assert set(response.json()["error"]) >= {"code", "message"}


def test_only_json_is_accepted_and_returned(api):
    form = api.post("/api/v1/trips/", {"load_lb": 1})
    assert form.status_code == 415
    assert api.get(HEALTH, headers={"accept": "text/html"}).status_code == 406


def test_wrong_method(api):
    assert api.get("/api/v1/trips/").status_code == 405


def test_vercel_serves_the_same_policy_as_django(api):
    """On Vercel the CDN serves the page, so the policy is written twice. Keep them identical."""
    config = json.loads((Path(__file__).parents[3] / "vercel.json").read_text())
    static = {h["key"]: h["value"] for rule in config["headers"] for h in rule["headers"]}
    django = api.get(HEALTH).headers

    def directives(policy: str) -> set[str]:
        return {re.sub(r"\s+", " ", part.strip()) for part in policy.split(";") if part.strip()}

    assert directives(static["Content-Security-Policy"]) == directives(
        django["Content-Security-Policy"]
    )
    for name in ("Permissions-Policy", "Referrer-Policy", "X-Frame-Options",
                 "X-Content-Type-Options", "Strict-Transport-Security",
                 "Cross-Origin-Opener-Policy", "Cross-Origin-Resource-Policy"):  # fmt: skip
        assert static[name] == django[name]
