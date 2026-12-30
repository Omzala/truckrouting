import { describe, expect, test } from 'vitest';

import { sampleRoute } from '../test/sampleRoute';
import { buildJourney, checkpointAt, timeBlocks, truckAt } from './journey';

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
