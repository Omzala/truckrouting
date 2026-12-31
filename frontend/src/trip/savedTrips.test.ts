import { beforeEach, expect, test } from 'vitest';

import type { Place, TripPlan } from '../api/types';
import { sampleRoute } from '../test/sampleRoute';
import { describeChange, useSavedTrips, type Verdict } from './savedTrips';
import { emptyDraft, type TripRequest } from './tripRequest';

const place = (label: string): Place => ({
  label,
  detail: '',
  lat: 41.85,
  lon: -87.65,
  timezone: 'America/Chicago',
});

const trip = (to: string, change: Partial<TripRequest> = {}): TripRequest => ({
  ...emptyDraft(),
  origin: place('Chicago, IL'),
  destination: place(to),
  departure: '2026-12-30T06:00',
  ...change,
});

const plan = (severeMiles: number) =>
  ({
    routes: [
      sampleRoute({
        worst: severeMiles > 0 ? 'severe' : 'low',
        score: { ...sampleRoute().score, severe_miles: severeMiles },
      }),
    ],
    recommendation: { route_id: 'A' },
  }) as TripPlan;

const saved = () => useSavedTrips.getState();

beforeEach(() => {
  localStorage.clear();
  useSavedTrips.setState({ trips: [], change: null });
});

test('opening a trip again says what the forecast has changed', () => {
  saved().save(trip('Denver, CO'), plan(62));
  expect(saved().change).toBeNull(); // nothing to compare with yet
  saved().save(trip('Denver, CO'), plan(20));
  expect(saved().change).toBe('The forecast got better: 20 dangerous miles, and 62 before.');
  saved().save(trip('Denver, CO'), plan(20));
  expect(saved().change).toBeNull();
});

test('the same journey is kept once, and only the last few are kept', () => {
  saved().save(trip('Denver, CO'), plan(0));
  saved().save(trip('Denver, CO', { loadLb: 20_000 }), plan(0));
  expect(saved().trips).toHaveLength(1);
  for (const town of ['Omaha, NE', 'Dallas, TX', 'Tulsa, OK', 'Reno, NV', 'Boise, ID']) {
    saved().save(trip(town), plan(0));
  }
  expect(saved().trips).toHaveLength(5);
  expect(
    saved()
      .trips.map(({ hash }) => hash)
      .join(),
  ).not.toContain('Denver');
});

test('a trip can be forgotten', () => {
  saved().save(trip('Denver, CO'), plan(0));
  saved().forget(saved().trips[0]?.hash ?? '');
  expect(saved().trips).toEqual([]);
  expect(localStorage.getItem('haulcast.trips')).toBe('[]');
});

test('another best route matters more than a few miles', () => {
  const verdict: Verdict = { routeId: 'A', worst: 'high', dangerousMiles: 40, checkedAt: '' };
  expect(describeChange(verdict, { ...verdict, routeId: 'C', dangerousMiles: 0 })).toBe(
    'The best route is now C. It was A.',
  );
  expect(describeChange(verdict, { ...verdict, worst: 'severe' })).toContain('got worse');
});
