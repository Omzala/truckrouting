/**
 * Turns the corridor forecast into a block of numbers for the GPU.
 *
 * The API sends one reading per grid cell and hour, about 35 miles apart on a long trip. Drawn as
 * it is, that looks like a mosaic. Here the gaps outside the corridor are filled and the grid is
 * made finer with a smooth curve through the readings, so the map shows weather and not squares.
 */

import type { Condition, Corridor } from '../../api/types';
import { toMercator, type LonLat } from '../../lib/geo';

/** Finer points between two readings, per direction. */
const REFINE = 4;
/** Values per point: wind, rain, snow, and one spare because GPUs work in fours. */
const CHANNELS = 4;

const CONDITIONS: Condition[] = ['wind_mph', 'rain_in_per_hr', 'snow_in_per_hr'];

export interface WeatherField {
  /** Map position of the first (north-west) point, and the distance between points. */
  x: number;
  y: number;
  step: number;
  width: number;
  height: number;
  hours: number;
  /** Hour by hour, row by row, point by point, channel by channel. */
  values: Float32Array;
}

export interface FieldReading {
  wind: number;
  rain: number;
  snow: number;
}

export function buildField({ grid, conditions }: Corridor): WeatherField {
  const { columns, rows } = grid;
  const width = (columns - 1) * REFINE + 1;
  const height = (rows - 1) * REFINE + 1;
  const hours = conditions.wind_mph.values[0]?.length ?? 0;
  const values = new Float32Array(width * height * hours * CHANNELS);

  const nearest = nearestCells(grid.cells, columns, rows);
  const coarse = new Float32Array(columns * rows);
  CONDITIONS.forEach((condition, channel) => {
    const { scale, values: readings } = conditions[condition];
    for (let hour = 0; hour < hours; hour++) {
      nearest.forEach((cell, i) => {
        coarse[i] = (readings[cell]?.[hour] ?? 0) / scale;
      });
      refineInto(values, coarse, columns, rows, hour * width * height * CHANNELS + channel);
    }
  });
  return { x: grid.x, y: grid.y, step: grid.step / REFINE, width, height, hours, values };
}

/** Reads the field at a place and hour, blending the same way the GPU does. */
export function readField(field: WeatherField, place: LonLat, hour: number): FieldReading | null {
  const [mercatorX, mercatorY] = toMercator(place);
  const x = withinEdges((mercatorX - field.x) / field.step, field.width - 1);
  const y = withinEdges((mercatorY - field.y) / field.step, field.height - 1);
  if (x === null || y === null) return null;

  const reading = { wind: 0, rain: 0, snow: 0 };
  const t = Math.min(Math.max(hour, 0), field.hours - 1);
  for (const [k, kShare] of split(t)) {
    for (const [j, jShare] of split(y)) {
      for (const [i, iShare] of split(x)) {
        const share = iShare * jShare * kShare;
        if (share === 0) continue; // also skips the point past the last one
        const at = ((k * field.height + j) * field.width + i) * CHANNELS;
        reading.wind += (field.values[at] ?? 0) * share;
        reading.rain += (field.values[at + 1] ?? 0) * share;
        reading.snow += (field.values[at + 2] ?? 0) * share;
      }
    }
  }
  return reading;
}

/** Null outside 0 to `last`. A point on the edge must not fall off it by a rounding error. */
function withinEdges(position: number, last: number): number | null {
  const clamped = Math.min(Math.max(position, 0), last);
  return Math.abs(clamped - position) < 1e-6 ? clamped : null;
}

/** The two whole positions around `value`, with how much each counts. */
function split(value: number): [number, number][] {
  const low = Math.floor(value);
  return [
    [low, 1 - (value - low)],
    [low + 1, value - low],
  ];
}

/** For every square of the grid, which reading to use: its own, or the closest one there is. */
function nearestCells(cells: number[], columns: number, rows: number): Int32Array {
  const places = cells.map((cell) => [cell % columns, Math.floor(cell / columns)] as const);
  return Int32Array.from({ length: columns * rows }, (_, square) => {
    const column = square % columns;
    const row = Math.floor(square / columns);
    let best = 0;
    let bestDistance = Infinity;
    places.forEach(([c, r], i) => {
      const distance = (c - column) ** 2 + (r - row) ** 2;
      if (distance < bestDistance) [best, bestDistance] = [i, distance];
    });
    return best;
  });
}

/** Writes a finer copy of `coarse` into one channel of `target`, first by column, then by row. */
function refineInto(
  target: Float32Array,
  coarse: Float32Array,
  columns: number,
  rows: number,
  offset: number,
): void {
  const width = (columns - 1) * REFINE + 1;
  const height = (rows - 1) * REFINE + 1;
  const wide = new Float32Array(width * rows);
  for (let row = 0; row < rows; row++) {
    for (let x = 0; x < width; x++) {
      wide[row * width + x] = curveAt(coarse, row * columns, 1, columns, x / REFINE);
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = curveAt(wide, x, width, rows, y / REFINE);
      target[offset + (y * width + x) * CHANNELS] = Math.max(0, value);
    }
  }
}

/**
 * Catmull-Rom interpolation along one line of `source`. The curve passes through every reading, so
 * a storm's peak keeps its strength, which a plain blur would take away.
 */
function curveAt(
  source: Float32Array,
  start: number,
  stride: number,
  length: number,
  position: number,
): number {
  const i = Math.min(Math.floor(position), Math.max(0, length - 2));
  const t = position - i;
  const at = (index: number) =>
    source[start + Math.min(length - 1, Math.max(0, index)) * stride] ?? 0;
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
