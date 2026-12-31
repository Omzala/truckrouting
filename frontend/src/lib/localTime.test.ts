import { expect, test } from 'vitest';

import { fromLocalTime, nextQuarterHour, toLocalTime } from './localTime';

test('a clock and a moment say the same thing in both directions', () => {
  const moment = new Date('2026-12-30T19:15:00Z');
  expect(toLocalTime(moment, 'America/Denver')).toBe('2026-12-30T12:15');
  expect(fromLocalTime('2026-12-30T12:15', 'America/Denver')).toEqual(moment);
  expect(fromLocalTime('2026-07-01T12:15', 'America/Denver').toISOString()).toBe(
    '2026-07-01T18:15:00.000Z',
  );
});

test('is right on the day the clocks change', () => {
  // On 8 March 2026 at 2 AM, clocks in Chicago jump to 3 AM.
  expect(fromLocalTime('2026-03-08T01:30', 'America/Chicago').toISOString()).toBe(
    '2026-03-08T07:30:00.000Z',
  );
  expect(fromLocalTime('2026-03-08T03:30', 'America/Chicago').toISOString()).toBe(
    '2026-03-08T08:30:00.000Z',
  );
});

test('the next quarter hour is never in the past', () => {
  const now = new Date('2026-12-30T19:01:00Z');
  expect(nextQuarterHour('America/Chicago', now)).toBe('2026-12-30T13:15');
  expect(nextQuarterHour('America/Chicago', new Date('2026-12-30T19:15:00Z'))).toBe(
    '2026-12-30T13:15',
  );
});
