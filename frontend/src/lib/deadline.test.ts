import { expect, test } from 'vitest';

import type { DepartureOption } from '../api/types';
import { arrivalOf, describeSlack, latestOnTime, readDeadline } from './deadline';

const CHICAGO = 'America/Chicago';

const leaving = (departure: string, hours: number) =>
  ({ departure, score: { travel_minutes: hours * 60 } }) as DepartureOption;

test('an appointment is on the clock where the load is delivered', () => {
  const deadline = readDeadline('2026-12-30T12:00', CHICAGO);
  expect(deadline?.moment.toISOString()).toBe('2026-12-30T18:00:00.000Z');
  expect(deadline?.slack('2026-12-30T17:30:00Z')).toBe(1800);
  expect(deadline?.slack('2026-12-30T19:00:00Z')).toBe(-3600);
  expect(readDeadline(null, CHICAGO)).toBeNull();
});

test.each([
  [4800, '1 h 20 m early'],
  [-2100, '35 min late'],
  [30, 'Just in time'],
])('%i seconds to spare is "%s"', (seconds, text) => {
  expect(describeSlack(seconds)).toBe(text);
});

test('finds the last departure that still makes it', () => {
  const deadline = readDeadline('2026-12-30T12:00', CHICAGO);
  if (!deadline) throw new Error('no deadline');
  // The middle one meets a storm, takes a longer route and is late. The last one is on time again.
  const options = [
    leaving('2026-12-30T10:00:00Z', 5),
    leaving('2026-12-30T11:00:00Z', 9),
    leaving('2026-12-30T12:00:00Z', 5),
    leaving('2026-12-30T14:00:00Z', 5),
  ];
  expect(latestOnTime(options, deadline)).toBe(options[2]);
  expect(latestOnTime(options.slice(1, 2), deadline)).toBeNull();
  expect(options[0] && arrivalOf(options[0]).toISOString()).toBe('2026-12-30T15:00:00.000Z');
});
