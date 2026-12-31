import { describe, expect, test } from 'vitest';

import { sampleRoute } from '../test/sampleRoute';
import {
  buildJourney,
  checkpointAt,
  headingAt,
  placeOnRoute,
  shiftAt,
  timeBlocks,
  truckAt,
} from './journey';

const HOUR = 3600;
const journey = buildJourney(sampleRoute());

describe('where the truck is', () => {
  test.each([
    { hours: 0, longitude: 0, mile: 0, state: 'driving' },
    { hours: 0.5, longitude: 0.5, mile: 25, state: 'driving' },
    { hours: 2, longitude: 2, mile: 100, state: 'resting' },
    { hours: 2.9, longitude: 2, mile: 100, state: 'resting' },
    { hours: 3.5, longitude: 2.5, mile: 125, state: 'driving' },
    { hours: 5, longitude: 4, mile: 200, state: 'arrived' },
    { hours: 40, longitude: 4, mile: 200, state: 'arrived' },
  ])('$hours hours after departure', ({ hours, longitude, mile, state }) => {
    const truck = truckAt(journey, hours * HOUR);
    expect(truck.position[0]).toBeCloseTo(longitude, 6);
    expect(truck.mile).toBeCloseTo(mile, 6);
    expect(truck.state).toBe(state);
  });
});

test('the trip becomes blocks of time that leave no gap', () => {
  const blocks = timeBlocks(journey);
  expect(
    blocks.map((block) => [
      block.kind === 'driving' ? block.level : 'rest',
      block.from / HOUR,
      block.to / HOUR,
    ]),
  ).toEqual([
    ['low', 0, 1.5],
    ['severe', 1.5, 2],
    ['rest', 2, 3],
    ['severe', 3, 3.5],
    ['low', 3.5, 5],
  ]);
});

test('finds the checkpoint that speaks for a mile', () => {
  const route = sampleRoute();
  expect(checkpointAt(route, 74)?.mile).toBe(50);
  expect(checkpointAt(route, 76)?.mile).toBe(100);
});

describe('finding a driver on the route', () => {
  test.each([
    { at: [0, 0], mile: 0, hours: 0 },
    { at: [0.5, 0], mile: 25, hours: 0.5 },
    { at: [2.5, 0], mile: 125, hours: 3.5 }, // after the hour of rest at longitude 2
    { at: [9, 0], mile: 200, hours: 5 }, // past the end of the road
  ] as const)('at $at', ({ at, mile, hours }) => {
    const place = placeOnRoute(journey, [...at]);
    expect(place.mile).toBeCloseTo(mile, 3);
    expect(place.seconds / HOUR).toBeCloseTo(hours, 3);
  });

  test('knows how far away from the road they are', () => {
    const { milesAway, mile } = placeOnRoute(journey, [1, 0.1]);
    expect(milesAway).toBeCloseTo(6.9, 1); // a tenth of a degree
    expect(mile).toBeCloseTo(50, 3);
  });
});

test('the road points east all the way', () => {
  for (const mile of [0, 100, 199, 200]) expect(headingAt(journey, mile)).toBeCloseTo(90, 6);
});

describe('the shift of a driver on the way', () => {
  const RESTED = { drivenHours: 0, waitedHours: 0 };
  const hours = (count: number) => count * 3600;

  test('is what they drove and waited, on top of what they had done before', () => {
    const journey = buildJourney(sampleRoute()); // an hour of rest from hour 2 to 3
    expect(shiftAt(journey, hours(1.5), RESTED)).toEqual({ drivenHours: 1.5, waitedHours: 0 });
    expect(shiftAt(journey, hours(2.5), RESTED)).toEqual({ drivenHours: 2, waitedHours: 0.5 });
    expect(shiftAt(journey, hours(4), { drivenHours: 5, waitedHours: 1 })).toEqual({
      drivenHours: 8,
      waitedHours: 2,
    });
  });

  test('starts anew after ten hours off, and not before they are over', () => {
    const [rest] = sampleRoute().rests;
    if (!rest) throw new Error('the sample has a rest');
    const night = { ...rest, kind: 'off_duty' as const, seconds: hours(10) };
    const journey = buildJourney(sampleRoute({ rests: [night] }));
    const before = { drivenHours: 6, waitedHours: 0 };
    expect(shiftAt(journey, hours(8), before)).toEqual({ drivenHours: 8, waitedHours: 0 });
    expect(shiftAt(journey, hours(13), before)).toEqual({ drivenHours: 1, waitedHours: 0 });
  });
});
