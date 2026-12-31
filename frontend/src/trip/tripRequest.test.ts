import { describe, expect, test } from 'vitest';

import {
  checkDraft,
  emptyDraft,
  fromShareHash,
  leavingAt,
  stoppingAt,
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
  deliverBy: '2026-12-31T16:00',
  loadLb: 42_000,
  heightFt: 14,
  hazmat: true,
  intervalMiles: 10,
  restBreaks: false,
  drivenHours: 5.5,
  waitedHours: 1.25,
  stormDrill: true,
  drillDeparture: '2026-12-30T07:00',
  stop: { routeId: 'A', mile: 382.9, hours: 10 },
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

  test('fall back to what is usual for a choice that is not offered', () => {
    expect(fromShareHash(withParam('every', '3'))?.intervalMiles).toBe(25);
    expect(fromShareHash(withParam('height', '40'))?.heightFt).toBe(13.5);
  });

  test.each(['', 'A', 'D~100~10', 'A~0~10', 'A~100~99', 'A~x~y'])(
    'leave out a stop that makes no sense: "%s"',
    (stop) => {
      expect(fromShareHash(withParam('stop', stop))?.stop).toBeNull();
    },
  );

  test('leave out what has its usual value, to stay short', () => {
    const plain = { ...trip, heightFt: 13.5, hazmat: false, stop: null, deliverBy: null };
    expect(toShareHash(plain)).not.toMatch(/height|hazmat|stop|by=/);
  });
});

test('says what is missing from the form', () => {
  expect(checkDraft({ ...emptyDraft(), loadLb: 0 })).toEqual({
    origin: 'Pick a starting place from the list.',
    destination: 'Pick a destination from the list.',
    loadLb: 'Enter a weight from 1 to 80,000 lb.',
  });
});

describe('a simulated storm stays where it was first placed', () => {
  const planned = { ...trip, drillDeparture: null };

  test('when the trip leaves later, or gets a stop', () => {
    const later = leavingAt(planned, '2026-12-30T18:00');
    expect(later).toMatchObject({ departure: '2026-12-30T18:00', stop: null });
    expect(later.drillDeparture).toBe('2026-12-30T08:00');
    expect(stoppingAt(planned, null).drillDeparture).toBe('2026-12-30T08:00');
  });

  test('when that happens twice', () => {
    const twice = leavingAt(leavingAt(planned, '2026-12-30T18:00'), '2026-12-30T20:00');
    expect(twice.drillDeparture).toBe('2026-12-30T08:00');
  });

  test('and a real forecast needs no such thing', () => {
    const real = { ...planned, stormDrill: false };
    expect(leavingAt(real, '2026-12-30T18:00').drillDeparture).toBeNull();
  });
});

describe('leaving later in the middle of a shift', () => {
  const tired = { ...trip, departure: '2026-12-30T08:00', drivenHours: 6, waitedHours: 1 };

  test('uses up the shift', () => {
    expect(leavingAt(tired, '2026-12-30T12:00')).toMatchObject({ drivenHours: 6, waitedHours: 5 });
  });

  test('starts a new one after ten hours', () => {
    expect(leavingAt(tired, '2026-12-30T18:00')).toMatchObject({ drivenHours: 0, waitedHours: 0 });
  });
});
