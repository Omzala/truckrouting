import { describe, expect, test } from 'vitest';

import type { Route, Score, TripPlan } from '../api/types';
import { sampleRoute } from '../test/sampleRoute';
import { readDeadline } from '../lib/deadline';
import { describeHazards, explainChoice, explainDeadline } from './explain';

function route(id: string, score: Partial<Score>, hours: number): Route {
  return sampleRoute({
    id,
    travel_seconds: hours * 3600,
    score: {
      no_travel_miles: 0,
      severe_miles: 0,
      high_miles: 0,
      average_risk: 0,
      travel_minutes: hours * 60,
      ...score,
    },
  });
}

function plan(best: Route, other: Route, decidedBy: keyof Score): TripPlan {
  return {
    routes: [best, other],
    recommendation: {
      route_id: best.id,
      is_safe: true,
      comparisons: [{ route_id: other.id, decided_by: decidedBy }],
    },
  } as TripPlan;
}

test.each([
  [
    plan(route('B', {}, 12), route('A', { severe_miles: 62 }, 10), 'severe_miles'),
    'Route A has 62 miles Severe. This one has none.',
  ],
  [
    plan(route('B', { high_miles: 5 }, 12), route('A', { high_miles: 40 }, 10), 'high_miles'),
    'Route A has 40 miles High. This one has only 5.',
  ],
  [
    plan(
      route('B', { average_risk: 0.2 }, 12),
      route('A', { average_risk: 0.5 }, 10),
      'average_risk',
    ),
    'Calmer than route A overall, with an average risk of 0.20 against 0.50.',
  ],
  [
    plan(route('A', {}, 10), route('B', {}, 10.75), 'travel_minutes'),
    'As safe as route B, and 45 min faster.',
  ],
])('explains the choice: %#', (trip, text) => {
  expect(explainChoice(trip)).toBe(text);
});

test('lists the dangerous miles, worst first', () => {
  expect(describeHazards(route('A', { high_miles: 1, no_travel_miles: 30 }, 5))).toBe(
    '30 miles No travel, 1 mile High',
  );
  expect(describeHazards(route('A', {}, 5))).toBeNull();
});

describe('when there is an appointment at noon in Chicago', () => {
  const noon = readDeadline('2026-12-30T12:00', 'America/Chicago');
  if (!noon) throw new Error('no deadline');
  const arriving = (id: string, clock: string, score: Partial<Score> = {}) => ({
    ...route(id, score, 5),
    arrival: `2026-12-30T${clock}:00Z`,
  });
  const explain = (best: Route, other: Route) =>
    explainDeadline(plan(best, other, 'severe_miles'), noon);

  test('says nothing if the best route makes it', () => {
    expect(explain(arriving('B', '17:59'), arriving('A', '12:00'))).toBeNull();
  });

  test('names a route that is on time, and what it costs', () => {
    expect(explain(arriving('B', '18:35'), arriving('A', '17:00', { severe_miles: 50 }))).toBe(
      'This gets there 35 min late. Route A is on time, but has 50 miles Severe.',
    );
    expect(explain(arriving('B', '18:35'), arriving('A', '17:00'))).toBe(
      'This gets there 35 min late. Route A is on time, with nothing above Moderate.',
    );
  });

  test('points at a stop that is on time, because that is also safe', () => {
    const trip = plan(
      arriving('B', '18:35'),
      arriving('A', '17:00', { severe_miles: 50 }),
      'severe_miles',
    );
    const stopover = { arrival: '2026-12-30T17:00:00Z' } as TripPlan['stopover'];
    expect(explainDeadline({ ...trip, stopover }, noon)).toBe(
      'This gets there 35 min late. The plan below is on time.',
    );
  });

  test('says so if none is', () => {
    expect(explain(arriving('B', '18:35'), arriving('A', '19:00'))).toBe(
      'This gets there 35 min late, and no other route is on time.',
    );
  });
});
