import { expect, test } from 'vitest';

import type { Route, Score, TripPlan } from '../api/types';
import { sampleRoute } from '../test/sampleRoute';
import { describeHazards, explainChoice } from './explain';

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
    'As safe as route B, and 45 m faster.',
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
