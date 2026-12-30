"""Lets the heatmap load in its own request, without a database.

Planning a trip returns a signed token that holds the corridor's grid. The browser sends it back to
get the forecast. Because only this server can sign one, nobody can use the endpoint to look up
places of their choice, which would make it a free proxy to the weather service.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from django.core import signing
from rest_framework.exceptions import ValidationError

from planner.domain.corridor import CorridorGrid
from planner.domain.geo import Coordinate
from planner.providers.weather.storm_drill import StormDrill
from planner.services.trip_planner import Corridor

_PURPOSE = "haulcast.corridor"
MAX_AGE = timedelta(hours=6)


def issue(corridor: Corridor) -> str:
    grid, storm = corridor.grid, corridor.storm
    token: str = signing.dumps(
        {
            "grid": [grid.x, grid.y, grid.step, grid.columns, grid.rows, grid.half_width_miles],
            "cells": grid.cells,
            "start": corridor.start.isoformat(),
            "storm": storm and [storm.centre, storm.peak.isoformat(), storm.radius_miles],
        },
        salt=_PURPOSE,
        compress=True,
    )
    return token


def redeem(token: str) -> Corridor:
    try:
        content = signing.loads(token, salt=_PURPOSE, max_age=MAX_AGE)
    except signing.BadSignature as error:  # also raised when the token has expired
        raise ValidationError({"token": ["Plan the trip again to refresh the heatmap."]}) from error

    x, y, step, columns, rows, half_width = content["grid"]
    storm = None
    if content["storm"]:
        centre, peak, radius = content["storm"]
        storm = StormDrill(Coordinate(*centre), datetime.fromisoformat(peak), radius)
    return Corridor(
        CorridorGrid(x, y, step, columns, rows, tuple(content["cells"]), half_width),
        datetime.fromisoformat(content["start"]),
        storm,
    )
