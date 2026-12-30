import { describe, expect, test } from 'vitest';

import {
  checkDraft,
  emptyDraft,
  fromShareHash,
  nextDeparture,
  toShareHash,
  type TripRequest,
} from './tripRequest';

const trip: TripRequest = {
  origin: {
    label: 'Chicago, IL',
    detail: '',
    lat: 41.88,
    lon: -87.63,
    timezone: 'America/Chicago',
  },
  destination: {
    label: 'Denver, CO',
    detail: '',
    lat: 39.74,
    lon: -104.98,
    timezone: 'America/Denver',
  },
  departure: '2026-12-30T08:00',
  loadLb: 42_000,
  intervalMiles: 10,
  restBreaks: false,
  stormDrill: true,
};

/** The link to `trip`, with one part of it changed by hand. */
function withParam(name: string, value: string): string {
  const params = new URLSearchParams(toShareHash(trip).slice(1));
  params.set(name, value);
  return `#${params.toString()}`;
}

describe('shared links', () => {
  test('carry the whole trip', () => {
    expect(fromShareHash(toShareHash(trip))).toEqual(trip);
  });

  test('keep the trip after "#", which browsers never send to a server', () => {
    expect(toShareHash(trip)).toMatch(/^#from=/);
  });

  test.each([
    ['nothing', ''],
    ['no destination', withParam('to', '')],
    ['a made-up time zone', withParam('from', '41~-87~America/Atlantis~Chicago, IL')],
    ['a place without a position', withParam('from', '~~America/Chicago~Chicago, IL')],
    ['a load that is not a number', withParam('load', 'heavy')],
    ['a load beyond the limit', withParam('load', '9000000')],
    ['a broken date', withParam('depart', '2026-99-99T08:00')],
  ])('are ignored when they hold %s', (_, hash) => {
    expect(fromShareHash(hash)).toBeNull();
  });

  test('fall back to 25 miles for an interval that is not offered', () => {
    expect(fromShareHash(withParam('every', '3'))?.intervalMiles).toBe(25);
  });
});

test('says what is missing from the form', () => {
  expect(checkDraft({ ...emptyDraft(), loadLb: 0 })).toEqual({
    origin: 'Pick a starting place from the list.',
    destination: 'Pick a destination from the list.',
    loadLb: 'Enter a weight from 1 to 80,000 lb.',
  });
});

test('"now" is the next quarter hour on the clock at the origin', () => {
  const now = new Date('2026-12-30T14:03:00Z');
  expect(nextDeparture('America/Chicago', now)).toBe('2026-12-30T08:15');
  expect(nextDeparture('America/Los_Angeles', now)).toBe('2026-12-30T06:15');
});
