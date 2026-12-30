import pytest

from planner.domain.geo import Coordinate
from planner.domain.weather import HOUR
from planner.providers.errors import UpstreamError
from planner.services.forecasts import MAX_PLACES, ForecastService, share_cells
from tests.builders import NOON, forecast, hours


class FakeSource:
    is_simulated = False
    heatmap_cells = 100

    def __init__(self, name, wind=5.0, *, fails=False):
        self.name = name
        self.wind = wind
        self.fails = fails
        self.asked = []

    def fetch(self, places, start, end):
        if self.fails:
            raise UpstreamError
        self.asked.append(list(places))
        count = (end - start) // HOUR + 1
        return [forecast(count, start, wind=lambda _: self.wind) for _ in places]


POINTS = [Coordinate(41, -90), Coordinate(41.5, -91), Coordinate(42, -92)]


def test_the_backup_source_answers_when_the_first_is_rate_limited():
    service = ForecastService([FakeSource("first", fails=True), FakeSource("backup", wind=12)])
    found = service.covering(POINTS, NOON, NOON + hours(10))
    assert found.source.name == "backup"
    assert found.by_position[POINTS[0]].at(NOON + hours(10)).wind_mph == 12


def test_no_weather_is_an_error_and_never_a_calm_day():
    service = ForecastService([FakeSource("a", fails=True), FakeSource("b", fails=True)])
    with pytest.raises(UpstreamError):
        service.covering(POINTS, NOON, NOON + hours(10))


def test_only_places_not_seen_before_are_requested():
    source = FakeSource("only")
    service = ForecastService([source])
    service.covering(POINTS[:2], NOON, NOON + hours(10))
    service.covering(POINTS, NOON + hours(1), NOON + hours(10))
    assert source.asked == [sorted(POINTS[:2]), [POINTS[2]]]


def test_every_minute_of_the_requested_time_is_covered():
    service = ForecastService([FakeSource("only")])
    start, end = NOON + hours(5.9), NOON + hours(18)
    found = service.covering(POINTS, start, end).by_position[POINTS[0]]
    found.at(start)
    found.at(end)


def test_cells_get_coarser_only_when_there_are_too_many():
    few = share_cells(POINTS)
    assert few == {p: p for p in POINTS}

    many = [Coordinate(30 + i / 50, -100 + i / 40) for i in range(1_000)]
    shared = share_cells(many)
    assert len(shared) == 1_000
    assert len(set(shared.values())) <= MAX_PLACES
    assert all(abs(p.lat - cell.lat) <= 0.16 for p, cell in shared.items())
