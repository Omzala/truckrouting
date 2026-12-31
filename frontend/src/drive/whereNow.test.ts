import { expect, test } from 'vitest';

import type { TripPlan } from '../api/types';
import { buildJourney } from '../lib/journey';
import { sampleRoute } from '../test/sampleRoute';
import { whereByPlan } from './whereNow';

const plan = { departure: '2026-12-30T12:00:00Z' } as TripPlan;
const at = (clock: string) =>
  whereByPlan(plan, buildJourney(sampleRoute()), new Date(`2026-12-30T${clock}:00Z`));

test('a driver without GPS is where the plan has them', () => {
  // An hour and a half in, at 50 miles an hour, just past the checkpoint at mile 50.
  expect(at('13:30')).toEqual({
    label: 'Town 1, NE',
    detail: '',
    lat: 0,
    lon: 1.5,
    timezone: 'America/Chicago',
  });
});

test('before the start they are at the start, and after the end there is nothing left to plan', () => {
  expect(at('11:00')).toMatchObject({ label: 'Town 0, NE', lon: 0 });
  expect(at('17:30')).toBeNull();
});
