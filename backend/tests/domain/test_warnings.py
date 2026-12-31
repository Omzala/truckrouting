from planner.domain.geo import Coordinate
from planner.domain.warnings import OfficialWarning, Severity, Waypost, warnings_on_route
from tests.builders import NOON, hours


def post(mile: float) -> Waypost:
    """At 50 mph, starting at noon."""
    return Waypost(Coordinate(40, -100 + mile / 50), mile, NOON + hours(mile / 50))


def warning(
    start: float, end: float, event: str = "High Wind Warning", severity=Severity.SEVERE
) -> OfficialWarning:
    return OfficialWarning(event, severity, NOON + hours(start), NOON + hours(end), "NWS Omaha NE")


def test_neighbouring_counties_become_one_stretch():
    posts = [post(mile) for mile in (0, 50, 100, 150, 200)]
    found = [[], [warning(0, 9)], [warning(0, 12)], [warning(0, 9)], []]
    (stretch,) = warnings_on_route(posts, found)
    assert (stretch.first.mile, stretch.last.mile) == (50, 150)
    assert stretch.warning.ends == NOON + hours(12)  # the longest of the three
    assert stretch.is_met


def test_a_stretch_is_as_grave_as_its_gravest_county_and_begins_with_the_first():
    mild, grave = warning(-1, 9), warning(-4, 7, severity=Severity.EXTREME)
    for found in ([[mild], [grave]], [[grave], [mild]]):
        (stretch,) = warnings_on_route([post(0), post(50)], found)
        assert stretch.warning.severity is Severity.EXTREME
        assert stretch.warning.starts == NOON + hours(-4)
        assert stretch.warning.ends == NOON + hours(9)


def test_the_same_warning_further_on_is_another_stretch():
    posts = [post(mile) for mile in (0, 50, 100)]
    found = [[warning(0, 9)], [], [warning(0, 9)]]
    assert [(s.first.mile, s.last.mile) for s in warnings_on_route(posts, found)] == [
        (0, 0),
        (100, 100),
    ]


def test_is_met_only_if_the_truck_is_there_while_it_is_in_force():
    """The truck passes mile 200 four hours after it leaves."""
    for start, end, is_met in [(3, 5, True), (4, 4, True), (0, 3.9, False), (4.1, 9, False)]:
        (stretch,) = warnings_on_route([post(200)], [[warning(start, end)]])
        assert stretch.is_met is is_met, (start, end)


def test_a_warning_that_ends_on_the_way_is_split_where_it_ends():
    posts = [post(mile) for mile in (50, 100, 150)]
    stretches = warnings_on_route(posts, [[warning(0, 2.5)]] * 3)
    assert [(s.first.mile, s.last.mile, s.is_met) for s in stretches] == [
        (50, 100, True),
        (150, 150, False),
    ]


def test_an_updated_warning_replaces_the_old_one():
    (stretch,) = warnings_on_route([post(50)], [[warning(0, 5), warning(0, 8)]])
    assert stretch.warning.ends == NOON + hours(8)


def test_the_worst_comes_first_where_several_apply():
    mild = warning(0, 9, "Wind Advisory", Severity.MODERATE)
    bad = warning(0, 9, "Blizzard Warning", Severity.EXTREME)
    stretches = warnings_on_route([post(50)], [[mild, bad]])
    assert [s.warning.event for s in stretches] == ["Blizzard Warning", "Wind Advisory"]
