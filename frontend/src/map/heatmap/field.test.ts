import { expect, test } from 'vitest';

import type { Corridor } from '../../api/types';
import type { LonLat } from '../../lib/geo';
import { buildField, readField } from './field';

/** A 3 by 2 grid whose middle cell of the bottom row is outside the corridor. */
function corridor(wind: number[][]): Corridor {
  const calm = wind.map((hours) => hours.map(() => 0));
  return {
    start: '2026-12-30T12:00:00Z',
    source: 'test',
    grid: {
      x: 0.25,
      y: 0.375,
      step: 0.01,
      columns: 3,
      rows: 2,
      cells: [0, 1, 2, 3, 5],
      half_width_miles: 20,
    },
    conditions: {
      wind_mph: { scale: 10, values: wind },
      rain_in_per_hr: { scale: 100, values: calm },
      snow_in_per_hr: { scale: 100, values: calm },
    },
    wind_from_tens: null,
  };
}

/** The place at a grid cell, by inverting the map projection. */
function placeAt(column: number, row: number): LonLat {
  const x = 0.25 + column * 0.01;
  const y = 0.375 + row * 0.01;
  return [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI];
}

const field = buildField(
  corridor([
    [100, 200],
    [500, 300],
    [100, 200],
    [100, 200],
    [100, 200],
  ]),
);

test('keeps every reading exactly where it was taken', () => {
  expect(readField(field, placeAt(0, 0), 0)?.wind).toBeCloseTo(10, 3);
  expect(readField(field, placeAt(1, 0), 0)?.wind).toBeCloseTo(50, 3);
  expect(readField(field, placeAt(1, 0), 1)?.wind).toBeCloseTo(30, 3);
});

test('blends between places and between hours', () => {
  const between = readField(field, placeAt(0.5, 0), 0)?.wind ?? 0;
  expect(between).toBeGreaterThan(15);
  expect(between).toBeLessThan(45);
  expect(readField(field, placeAt(1, 0), 0.5)?.wind).toBeCloseTo(40, 3);
});

test('fills cells outside the corridor from the nearest reading, and never goes below zero', () => {
  expect(readField(field, placeAt(1, 1), 0)?.wind).toBeGreaterThan(9);
  expect(Math.min(...field.values)).toBeGreaterThanOrEqual(0);
});

test('says nothing about places it does not cover', () => {
  expect(readField(field, [0, 0], 0)).toBeNull();
});

test('holds the last hour instead of running off the end', () => {
  expect(readField(field, placeAt(1, 0), 48)?.wind).toBeCloseTo(30, 3);
});
