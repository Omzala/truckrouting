import { describe, expect, test } from 'vitest';

import { departureTime, parseTrip } from './parseTrip';

/** Wednesday, 30 December 2026, 1:10 PM in Chicago. */
const NOW = new Date('2026-12-30T19:10:00Z');
const CHICAGO = 'America/Chicago';

const leaves = (text: string) => {
  const { departure } = parseTrip(text);
  return departure && departureTime(departure, CHICAGO, NOW);
};

describe('places and load', () => {
  test.each([
    ['Chicago to Denver tomorrow 6am, 42k', 'Chicago', 'Denver', 42_000],
    ['from Dallas, TX to Atlanta, GA', 'Dallas, TX', 'Atlanta, GA', null],
    ['fort worth to des moines 38,500 lbs', 'fort worth', 'des moines', 38_500],
    ['Toledo to Tomah leaving friday at 5:30 pm with 21 tons', 'Toledo', 'Tomah', 42_000],
    ['Reno → Elko 40000 lb', 'Reno', 'Elko', 40_000],
    ['chicago to denver 44k lbs', 'chicago', 'denver', 44_000],
    ['Chicago', 'Chicago', null, null],
    ['Chicago to', 'Chicago', null, null],
    ['', null, null, null],
  ])('%s', (text, from, to, loadLb) => {
    expect(parseTrip(text)).toMatchObject({ from, to, loadLb });
  });
});

describe('the departure, on the clock where the trip starts', () => {
  test.each([
    ['a to b tomorrow 6am', '2026-12-31T06:00'],
    ['a to b 6am', '2026-12-31T06:00'], // six has passed today
    ['a to b 3:45 pm', '2026-12-30T15:45'],
    ['a to b 15:45', '2026-12-30T15:45'],
    ['a to b friday', '2027-01-01T08:00'],
    ['a to b wed 9 am', '2027-01-06T09:00'], // nine has passed this Wednesday
    ['a to b wednesday 9 pm', '2026-12-30T21:00'],
    ['a to b tonight', '2026-12-30T20:00'],
    ['a to b tomorrow at noon', '2026-12-31T12:00'],
    ['a to b midnight', '2026-12-31T00:00'],
    ['a to b 12am', '2026-12-31T00:00'],
    ['a to b in 3 hours', '2026-12-30T16:10'],
    ['a to b in 2 days', '2027-01-01T13:10'],
    ['a to b now', '2026-12-30T13:10'],
  ])('%s', (text, expected) => {
    expect(leaves(text)).toBe(expected);
  });

  test('is left alone if it was not mentioned', () => {
    expect(leaves('Chicago to Denver 42k')).toBeNull();
  });

  test('uses the day it is where the trip starts, not where the driver is', () => {
    const lateEvening = new Date('2026-12-31T04:30:00Z'); // 10:30 PM in Chicago, 8:30 PM in LA
    const tomorrow = parseTrip('a to b tomorrow 6am').departure;
    expect(tomorrow && departureTime(tomorrow, CHICAGO, lateEvening)).toBe('2026-12-31T06:00');
    expect(tomorrow && departureTime(tomorrow, 'Europe/London', lateEvening)).toBe(
      '2027-01-01T06:00',
    );
  });
});
