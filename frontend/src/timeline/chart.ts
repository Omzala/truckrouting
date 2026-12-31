/** The sums behind the forecast chart: where a value or a mile is on it, in pixels. */

import type { Checkpoint } from '../api/types';

export interface Lane {
  top: number;
  bottom: number;
  /** The value at the top of the lane. The bottom is always 0, or the lowest land. */
  most: number;
  least: number;
}

export const yIn = ({ top, bottom, most, least }: Lane, value: number) =>
  bottom - ((Math.min(value, most) - least) / (most - least || 1)) * (bottom - top);

/** A line through a value at each checkpoint, as an SVG path. */
export function linePath(xs: number[], ys: number[]): string {
  return xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${round(x)} ${round(ys[i] ?? 0)}`).join('');
}

/** The same line, closed down to `floor`. */
export function areaPath(xs: number[], ys: number[], floor: number): string {
  const [first = 0, last = 0] = [xs[0], xs.at(-1)];
  return `${linePath(xs, ys)}L${round(last)} ${round(floor)}L${round(first)} ${round(floor)}Z`;
}

/** From where to where each checkpoint speaks for the road, in pixels. */
export function bands(xs: number[]): [number, number][] {
  return xs.map((x, i) => [
    i === 0 ? x : (x + (xs[i - 1] ?? x)) / 2,
    i === xs.length - 1 ? x : (x + (xs[i + 1] ?? x)) / 2,
  ]);
}

/** Runs of checkpoints for which `is` holds, as ranges of pixels. */
export function runs(
  points: Checkpoint[],
  xs: number[],
  is: (point: Checkpoint) => boolean,
): [number, number][] {
  const merged: [number, number][] = [];
  bands(xs).forEach(([from, to], i) => {
    const point = points[i];
    if (!point || !is(point)) return;
    const previous = merged.at(-1);
    if (previous?.[1] === from) previous[1] = to;
    else merged.push([from, to]);
  });
  return merged;
}

/** Round miles for the axis: a handful of them, never closer than `apart` pixels. */
export function mileTicks(miles: number, width: number, apart = 90): number[] {
  const step = [10, 25, 50, 100, 200, 250, 500, 1000].find(
    (candidate) => (candidate / miles) * width >= apart,
  );
  if (!step) return [0];
  return Array.from({ length: Math.floor(miles / step) + 1 }, (_, i) => i * step);
}

export function nearestIndex(xs: number[], x: number): number {
  return xs.reduce(
    (best, candidate, i) =>
      Math.abs(candidate - x) < Math.abs((xs[best] ?? Infinity) - x) ? i : best,
    0,
  );
}

const round = (value: number) => Math.round(value * 10) / 10;
