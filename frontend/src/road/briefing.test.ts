import { describe, expect, test } from 'vitest';

import type { Advisory, Checkpoint, OfficialWarning, Route } from '../api/types';
import { buildJourney } from '../lib/journey';
import type { RiskLevel } from '../lib/risk';
import { sampleRoute } from '../test/sampleRoute';
import { buildBriefing, countTrouble, namesInForce } from './briefing';
import { toSpeech } from './narrate';

const crosswind: Advisory = { hazard: 'crosswind', reading: 41, side: 'left' };

function briefing(change: Partial<Route> = {}, warnings: OfficialWarning[] = []) {
  return buildBriefing(buildJourney(sampleRoute(change)), warnings);
}

/** The sample route with some of its five checkpoints changed. */
function withCheckpoints(changes: Record<number, Partial<Checkpoint>>): Partial<Route> {
  return {
    checkpoints: sampleRoute().checkpoints.map((point, i) => ({ ...point, ...changes[i] })),
  };
}

const rough = (level: RiskLevel, wind_mph: number, gust_mph: number): Partial<Checkpoint> => ({
  risk: { level, wind: level, rain: 'low', snow: 'low', load_rule_applied: false },
  weather: { ...(sampleRoute().checkpoints[0] as Checkpoint).weather, wind_mph, gust_mph },
});

const kinds = (events: { kind: string }[]) => events.map(({ kind }) => kind);

test('a trip is told in the order it happens', () => {
  expect(kinds(briefing())).toEqual(['leave', 'weather', 'rest', 'arrive']);
});

describe('bad weather', () => {
  test('is one event per stretch, told at its worst', () => {
    const [, weather] = briefing(
      withCheckpoints({
        1: rough('moderate', 28, 40),
        2: rough('severe', 47, 66),
        3: rough('moderate', 26, 35),
      }),
    );
    expect(weather).toMatchObject({
      kind: 'weather',
      level: 'severe',
      title: 'Severe risk from wind',
      mile: 50,
    });
    expect(weather?.detail).toBe(
      'From Town 1, NE to Town 3, NE, 150 miles. Worst near Town 2, NE at 8:00 AM: 47 mph wind, gusts to 66.',
    );
  });

  const calm: Partial<Checkpoint> = {
    risk: { level: 'low', wind: 'low', rain: 'low', snow: 'low', load_rule_applied: false },
  };

  test('is one event if a single checkpoint in between is calm', () => {
    const events = briefing(
      withCheckpoints({ 1: rough('high', 36, 50), 2: calm, 3: rough('high', 38, 50) }),
    );
    expect(kinds(events).filter((kind) => kind === 'weather')).toHaveLength(1);
    expect(events[1]?.detail).toContain('From Town 1, NE to Town 3, NE, on and off for 150 miles.');
  });

  test('is two events with a longer calm in between', () => {
    const events = briefing(
      withCheckpoints({ 0: rough('high', 36, 50), 1: calm, 2: calm, 3: rough('high', 38, 50) }),
    );
    expect(kinds(events).filter((kind) => kind === 'weather')).toHaveLength(2);
  });
});

test('neighbouring checkpoints with the same hazard are one warning, with the strongest reading', () => {
  const events = briefing(
    withCheckpoints({
      1: { advisories: [{ ...crosswind, reading: 38 }] },
      2: { advisories: [crosswind] },
      3: { advisories: [{ ...crosswind, side: 'right' }] },
    }),
  );
  const hazards = events.filter(({ kind }) => kind === 'hazard');
  expect(hazards.map(({ title }) => title)).toEqual([
    'Crosswind from the left',
    'Crosswind from the right',
  ]);
  expect(hazards[0]?.detail).toContain('Gusts of 41 mph');
});

test('says when it gets dark and light, but only on the way', () => {
  const nights = [
    { from_seconds: 0, to_seconds: 3600 }, // leaves in the dark
    { from_seconds: 4 * 3600, to_seconds: 9 * 3600 }, // arrives in the dark
  ];
  const events = briefing({ nights });
  expect(events.filter(({ kind }) => kind === 'dusk' || kind === 'dawn')).toMatchObject([
    { kind: 'dawn', seconds: 3600, mile: 50 },
    { kind: 'dusk', seconds: 4 * 3600, mile: 150 },
  ]);
});

test('says where the clocks change', () => {
  const events = briefing(
    withCheckpoints({ 3: { timezone: 'America/Denver' }, 4: { timezone: 'America/Denver' } }),
  );
  expect(events.filter(({ kind }) => kind === 'clocks')).toMatchObject([
    { title: 'Clocks go back 1 h', detail: 'MST from around Town 3, NE', mile: 150 },
  ]);
});

describe('official warnings', () => {
  const warning: OfficialWarning = {
    event: 'Blizzard Warning',
    severity: 'extreme',
    starts: '2026-12-30T12:00:00Z',
    ends: '2026-12-30T18:00:00Z',
    office: 'NWS Hastings NE',
    is_met: true,
    from_mile: 100,
    to_mile: 150,
    near: 'Town 2, NE',
    timezone: 'America/Chicago',
    passes_at: '2026-12-30T14:00:00Z',
    lat: 0,
    lon: 2,
  };
  const detailOf = (change: Partial<OfficialWarning>) =>
    briefing({}, [{ ...warning, ...change }]).find(({ kind }) => kind === 'warning')?.detail;

  test('say whether they are in force when the truck passes', () => {
    expect(detailOf({})).toBe(
      'Near Town 2, NE, for 50 miles. In force when you pass, until Wed 12:00 PM. NWS Hastings NE.',
    );
    expect(detailOf({ is_met: false, ends: '2026-12-30T13:00:00Z' })).toContain(
      'Ends Wed 7:00 AM, before you get there',
    );
    expect(detailOf({ is_met: false, starts: '2026-12-30T15:00:00Z' })).toContain(
      'Starts Wed 9:00 AM, after you have passed',
    );
  });

  test('are named once each, the gravest first', () => {
    const watch: OfficialWarning = { ...warning, event: 'Flood Watch', severity: 'minor' };
    const missed = { ...warning, event: 'Avalanche Warning', is_met: false };
    expect(namesInForce([watch, warning, { ...warning, from_mile: 0 }, missed])).toEqual([
      'Blizzard Warning',
      'Flood Watch',
    ]);
    expect(namesInForce(undefined)).toEqual([]);
  });

  test('count as trouble only if they are met', () => {
    expect(countTrouble(briefing())).toBe(1); // the severe stretch of the sample
    expect(countTrouble(briefing({}, [warning]))).toBe(2);
    expect(countTrouble(briefing({}, [{ ...warning, is_met: false }]))).toBe(1);
  });
});

test('is read aloud with whole words', () => {
  const events = briefing(withCheckpoints({ 2: rough('severe', 47, 66) }));
  const spoken = events.map(toSpeech).join(' ');
  expect(spoken).toContain('47 mile an hour wind');
  expect(spoken).toContain('30 degrees and dry');
  expect(spoken).toContain('1-hour break');
  expect(spoken).not.toMatch(/mph|°F|in\/hr/);
});

test('says when there is nowhere known to park before a rest', () => {
  const [rest] = sampleRoute().rests;
  if (!rest) throw new Error('the sample has a rest');
  const lot = {
    name: 'Pilot',
    kind: 'truck_stop',
    near: 'Town 1, NE',
    lat: 0,
    lon: 1,
    mile: 90,
    miles_off_route: 0.2,
  } as const;
  const detailWith = (parking: (typeof rest)['parking']) =>
    briefing({ rests: [{ ...rest, parking }] }).find(({ kind }) => kind === 'rest')?.detail;
  expect(detailWith([])).toContain('no truck stop on our list');
  expect(detailWith([lot])).not.toContain('no truck stop');
});
