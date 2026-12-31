import { expect, test } from 'vitest';

import type { Corridor } from '../../api/types';
import { buildWind, cellsWithin, drift, newSpark, windAt } from './flow';

/** A 3 by 2 grid with one square, the last, outside the corridor. 20 mph everywhere. */
function corridor(tensOfDegrees: number | null): Corridor {
  const cells = [0, 1, 2, 3, 4];
  const all = (value: number) => cells.map(() => [value, value]);
  return {
    start: '2026-12-30T12:00:00Z',
    source: 'test',
    grid: { x: 0.2, y: 0.4, step: 0.01, columns: 3, rows: 2, cells, half_width_miles: 20 },
    conditions: {
      wind_mph: { scale: 10, values: all(200) },
      rain_in_per_hr: { scale: 100, values: all(0) },
      snow_in_per_hr: { scale: 100, values: all(0) },
    },
    wind_from_tens: tensOfDegrees === null ? null : all(tensOfDegrees),
  };
}

const field = (tens: number) => {
  const wind = buildWind(corridor(tens));
  if (!wind) throw new Error('no wind');
  return wind;
};

test.each([
  ['north', 0, 0, 20], // a north wind blows towards the south
  ['east', 9, -20, 0],
  ['south', 18, 0, -20],
  ['west', 27, 20, 0],
])('a wind from the %s blows the other way', (_, tens, east, south) => {
  const wind = windAt(field(tens), 0.205, 0.405, 0);
  expect(wind?.east).toBeCloseTo(east, 4);
  expect(wind?.south).toBeCloseTo(south, 4);
});

test('there is none where nobody knows it', () => {
  expect(buildWind(corridor(null))).toBeNull();
  expect(windAt(field(27), 0.1, 0.4, 0)).toBeNull(); // off the grid
  expect(windAt(field(27), 0.2195, 0.4095, 0)).toBeNull(); // by the square outside the corridor
});

test('sparks start inside the corridor and drift with the wind', () => {
  const wind = field(27);
  for (const random of [0, 0.3, 0.6, 0.99]) {
    const { x, y, age, life } = newSpark(wind, undefined, () => random);
    const isInASquare = corridor(27).grid.cells.some(
      (cell) =>
        Math.abs(x - 0.2 - (cell % 3) * 0.01) <= 0.0051 &&
        Math.abs(y - 0.4 - Math.floor(cell / 3) * 0.01) <= 0.0051,
    );
    expect(isInASquare).toBe(true);
    expect(age).toBeLessThanOrEqual(life);
  }
  const spark = { x: 0.205, y: 0.405, age: 0, life: 2 };
  drift(spark, wind, 0, 0.1, 10_000);
  expect(spark.x).toBeCloseTo(0.205 + 3 / 10_000, 9); // 20 mph for a tenth of a second: 3 pixels
  expect(spark.y).toBeCloseTo(0.405, 9);
});

test('a spark ends when its time is up', () => {
  const spark = { x: 0.205, y: 0.405, age: 1.95, life: 2 };
  expect(drift(spark, field(27), 0, 0.1, 10_000)).toBeNull();
});

test('sparks gather in the part of the corridor that is on screen', () => {
  const wind = field(27);
  // The grid is 3 squares wide and 2 high. This is its upper right corner.
  expect(cellsWithin(wind, { from: [0.215, 0.39], to: [0.3, 0.405] })).toEqual([2]);
  expect(cellsWithin(wind, { from: [0.8, 0.8], to: [0.9, 0.9] })).toEqual([0, 1, 2, 3, 4]);
});
