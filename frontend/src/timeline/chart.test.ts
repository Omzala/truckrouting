import { expect, test } from 'vitest';

import { sampleRoute } from '../test/sampleRoute';
import { areaPath, bands, linePath, mileTicks, nearestIndex, runs, yIn } from './chart';

const LANE = { top: 10, bottom: 60, most: 50, least: 0 };

test('values run from the bottom of a lane to its top, and never out of it', () => {
  expect([0, 25, 50, 80].map((value) => yIn(LANE, value))).toEqual([60, 35, 10, 10]);
  expect(yIn({ ...LANE, most: 0 }, 0)).toBe(60); // flat land has no height to divide by
});

test('paths go through every value, and areas come back along the floor', () => {
  expect(linePath([0, 10], [5, 7.04])).toBe('M0 5L10 7');
  expect(areaPath([0, 10], [5, 7], 60)).toBe('M0 5L10 7L10 60L0 60Z');
});

test('each checkpoint covers the road halfway to its neighbours', () => {
  expect(bands([0, 10, 30])).toEqual([
    [0, 5],
    [5, 20],
    [20, 30],
  ]);
});

test('neighbours in the dark are one night', () => {
  const points = sampleRoute().checkpoints.map((point, i) => ({
    ...point,
    is_dark: i === 1 || i === 2 || i === 4,
  }));
  expect(runs(points, [0, 10, 20, 30, 40], ({ is_dark }) => is_dark)).toEqual([
    [5, 25],
    [35, 40],
  ]);
});

test('the axis has a few round miles, however long the trip', () => {
  expect(mileTicks(1025, 900)).toEqual([0, 200, 400, 600, 800, 1000]);
  expect(mileTicks(60, 900)).toEqual([0, 10, 20, 30, 40, 50, 60]);
  expect(mileTicks(3000, 80)).toEqual([0]);
});

test('finds the checkpoint under the pointer', () => {
  expect([-5, 4, 6, 99].map((x) => nearestIndex([0, 10, 20], x))).toEqual([0, 0, 1, 2]);
});
