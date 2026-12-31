/** The wind over the corridor as arrows of speed, and the sparks that drift along them. */

import type { Corridor } from '../../api/types';

export interface WindField {
  x: number;
  y: number;
  step: number;
  columns: number;
  rows: number;
  hours: number;
  /** For each hour and square of the grid: miles per hour towards the east and the south. */
  east: Float32Array;
  south: Float32Array;
  /** The squares inside the corridor, as a list and as a 1 for each. */
  cells: number[];
  inside: Uint8Array;
}

export interface Spark {
  x: number;
  y: number;
  /** Seconds it has drifted, out of the seconds it will. */
  age: number;
  life: number;
}

/** Pixels that one mile per hour of wind moves a spark in a second. */
const PIXELS_PER_MPH = 1.5;
const LONGEST_LIFE = 2.4;

/** Null when the weather service does not say where the wind comes from. */
export function buildWind({ grid, conditions, wind_from_tens: from }: Corridor): WindField | null {
  if (!from) return null;
  const { columns, rows, cells, x, y, step } = grid;
  const { scale, values } = conditions.wind_mph;
  const hours = values[0]?.length ?? 0;
  const squares = columns * rows;
  const field: WindField = {
    x,
    y,
    step,
    columns,
    rows,
    hours,
    east: new Float32Array(squares * hours),
    south: new Float32Array(squares * hours),
    cells,
    inside: new Uint8Array(squares),
  };
  cells.forEach((square, i) => {
    field.inside[square] = 1;
    for (let hour = 0; hour < hours; hour++) {
      const mph = (values[i]?.[hour] ?? 0) / scale;
      // It is named after where it comes from, and drifts the other way.
      const angle = ((from[i]?.[hour] ?? 0) * 10 * Math.PI) / 180;
      field.east[hour * squares + square] = -mph * Math.sin(angle);
      field.south[hour * squares + square] = mph * Math.cos(angle);
    }
  });
  return field;
}

/** The wind at a place on the map's unit square, or null outside the corridor. */
export function windAt(field: WindField, x: number, y: number, hour: number) {
  const { columns, rows, inside, east, south } = field;
  const column = (x - field.x) / field.step;
  const row = (y - field.y) / field.step;
  const left = Math.floor(column);
  const top = Math.floor(row);
  if (left < 0 || top < 0 || left >= columns - 1 || top >= rows - 1) return null;

  const frame = Math.min(field.hours - 1, Math.round(hour)) * columns * rows;
  let [weight, sumEast, sumSouth] = [0, 0, 0];
  for (const [i, j] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ] as const) {
    const square = (top + j) * columns + left + i;
    if (!inside[square]) continue;
    const share = Math.abs(1 - i - (column - left)) * Math.abs(1 - j - (row - top));
    weight += share;
    sumEast += (east[frame + square] ?? 0) * share;
    sumSouth += (south[frame + square] ?? 0) * share;
  }
  // At the very edge there is too little to go by.
  return weight > 0.25 ? { east: sumEast / weight, south: sumSouth / weight } : null;
}

/** The squares of the corridor inside a part of the map, or all of them if none are. */
export function cellsWithin(
  field: WindField,
  view: { from: [number, number]; to: [number, number] },
) {
  const inView = field.cells.filter((square) => {
    const x = field.x + (square % field.columns) * field.step;
    const y = field.y + Math.floor(square / field.columns) * field.step;
    return x >= view.from[0] && x <= view.to[0] && y >= view.from[1] && y <= view.to[1];
  });
  return inView.length > 0 ? inView : field.cells;
}

/** A spark somewhere in the given squares, at a random moment of its life. */
export function newSpark(
  field: WindField,
  cells: number[] = field.cells,
  random: () => number = Math.random,
): Spark {
  const square = cells[Math.floor(random() * cells.length)] ?? 0;
  const life = LONGEST_LIFE * (0.5 + random() / 2);
  return {
    x: field.x + ((square % field.columns) + random() - 0.5) * field.step,
    y: field.y + (Math.floor(square / field.columns) + random() - 0.5) * field.step,
    age: random() * life,
    life,
  };
}

/**
 * Moves a spark for some seconds, and returns the wind it drifts on. Null means that it is time for
 * a new one. `worldSize` is the width of the whole map in pixels, so that sparks are as fast on
 * screen at every zoom.
 */
export function drift(
  spark: Spark,
  field: WindField,
  hour: number,
  seconds: number,
  worldSize: number,
) {
  spark.age += seconds;
  if (spark.age >= spark.life) return null;
  const wind = windAt(field, spark.x, spark.y, hour);
  if (!wind) return null;
  const reach = (PIXELS_PER_MPH * seconds) / worldSize;
  spark.x += wind.east * reach;
  spark.y += wind.south * reach;
  return wind;
}
