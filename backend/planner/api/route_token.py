"""Lets official warnings load in their own request, without a database.

Works like the heatmap's token (see corridor_token.py). It holds points on a route and when the
truck passes them, signed, so that nobody can use the API to look up places of their choice.
"""

from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta

from django.core import signing
from rest_framework.exceptions import ValidationError

from planner.domain.assessment import RouteReport
from planner.domain.geo import Coordinate
from planner.domain.warnings import Waypost

_PURPOSE = "haulcast.route"
MAX_AGE = timedelta(hours=12)

# Warnings cover whole counties, and a county takes about an hour to cross.
_MOST_WAYPOSTS = 24
_MILES_APART = 40


def issue(report: RouteReport) -> str:
    count = len(report.checkpoints)
    miles_between = report.timetable.route.miles / (count - 1)
    every = max(1, round(_MILES_APART / miles_between), math.ceil(count / _MOST_WAYPOSTS))
    token: str = signing.dumps(
        [
            [
                round(c.checkpoint.position.lat, 2),
                round(c.checkpoint.position.lon, 2),
                round(c.checkpoint.mile, 1),
                round(c.eta.timestamp()),
            ]
            for c in report.checkpoints[::every]
        ],
        salt=_PURPOSE,
        compress=True,
    )
    return token


def redeem(token: str) -> list[Waypost]:
    try:
        content = signing.loads(token, salt=_PURPOSE, max_age=MAX_AGE)
    except signing.BadSignature as error:  # also raised when the token has expired
        problem = "Plan the trip again to refresh the warnings."
        raise ValidationError({"token": [problem]}) from error
    return [
        Waypost(Coordinate(lat, lon), mile, datetime.fromtimestamp(eta, UTC))
        for lat, lon, mile, eta in content
    ]
