/** Where a truck is at any moment of its trip, rest stops included. */

import type { Checkpoint, Route } from '../api/types';
import { decodePolyline, interpolate, toMercator, type LonLat } from './geo';
import type { RiskLevel } from './risk';

export interface Journey {
  route: Route;
  points: LonLat[];
  /** Distance along the line to each point, in map units. */
  distances: Float64Array;
  /** Moments where the truck's position is known, in order. */
  knots: Knot[];
}

interface Knot {
  seconds: number;
  vertex: number;
  mile: number;
}

export interface TruckStatus {
  position: LonLat;
  mile: number;
  state: 'driving' | 'resting' | 'arrived';
}

export type TimeBlock = { from: number; to: number } & (
  { kind: 'driving'; level: RiskLevel } | { kind: 'resting' }
);

export function buildJourney(route: Route): Journey {
  const points = decodePolyline(route.geometry);
  const distances = new Float64Array(points.length);
  let previous = toMercator(points[0] ?? [0, 0]);
  points.forEach((point, i) => {
    const current = toMercator(point);
    distances[i] =
      (distances[i - 1] ?? 0) + Math.hypot(current[0] - previous[0], current[1] - previous[1]);
    previous = current;
  });

  const knots = [
    ...route.checkpoints.map(({ elapsed_seconds: seconds, vertex, mile }) => ({
      seconds,
      vertex,
      mile,
    })),
    ...route.rests.flatMap(({ starts_after_seconds: start, seconds, vertex, mile }) => [
      { seconds: start, vertex, mile },
      { seconds: start + seconds, vertex, mile },
    ]),
  ].sort((a, b) => a.seconds - b.seconds || a.vertex - b.vertex);

  return { route, points, distances, knots };
}

export function truckAt({ points, distances, knots }: Journey, seconds: number): TruckStatus {
  const last = knots.at(-1);
  const after = knots.findIndex((knot) => knot.seconds > seconds);
  const from = knots[after - 1];
  const to = knots[after];
  if (!from || !to) {
    const end = after === 0 ? knots[0] : last;
    return {
      position: points[end?.vertex ?? 0] ?? [0, 0],
      mile: end?.mile ?? 0,
      state: after === 0 ? 'driving' : 'arrived',
    };
  }

  const share = (seconds - from.seconds) / (to.seconds - from.seconds);
  return {
    position: alongLine(points, distances, from.vertex, to.vertex, share),
    mile: from.mile + (to.mile - from.mile) * share,
    state: from.vertex === to.vertex ? 'resting' : 'driving',
  };
}

/** The point at a share of the way along the road, from 0 at the start to 1 at the end. */
export function pointAtShare({ points, distances }: Journey, share: number): LonLat {
  return alongLine(points, distances, 0, points.length - 1, Math.min(1, Math.max(0, share)));
}

/** The checkpoint whose stretch of road contains `mile`. */
export function checkpointAt(route: Route, mile: number): Checkpoint | undefined {
  return route.checkpoints.reduce<Checkpoint | undefined>(
    (nearest, checkpoint) =>
      !nearest || Math.abs(checkpoint.mile - mile) < Math.abs(nearest.mile - mile)
        ? checkpoint
        : nearest,
    undefined,
  );
}

/** The trip as blocks of time: driving at one risk level, or resting. */
export function timeBlocks({ route, knots }: Journey): TimeBlock[] {
  const blocks: TimeBlock[] = [];
  knots.forEach((to, i) => {
    const from = knots[i - 1];
    if (!from || to.seconds === from.seconds) return;
    if (from.vertex === to.vertex) {
      blocks.push({ kind: 'resting', from: from.seconds, to: to.seconds });
      return;
    }
    const secondsPerMile = (to.seconds - from.seconds) / (to.mile - from.mile);
    for (const { level, from_mile, to_mile } of route.stretches) {
      const start = Math.max(from.mile, from_mile);
      const end = Math.min(to.mile, to_mile);
      if (end <= start) continue;
      const block: TimeBlock = {
        kind: 'driving',
        level,
        from: from.seconds + (start - from.mile) * secondsPerMile,
        to: from.seconds + (end - from.mile) * secondsPerMile,
      };
      const previous = blocks.at(-1);
      if (previous?.kind === 'driving' && previous.level === level) previous.to = block.to;
      else blocks.push(block);
    }
  });
  return blocks;
}

function alongLine(
  points: LonLat[],
  distances: Float64Array,
  from: number,
  to: number,
  share: number,
): LonLat {
  const start = distances[from] ?? 0;
  const target = start + ((distances[to] ?? start) - start) * share;
  let low = from;
  let high = to;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((distances[middle] ?? 0) <= target) low = middle;
    else high = middle;
  }
  const a = points[low] ?? [0, 0];
  const b = points[high] ?? a;
  const length = (distances[high] ?? 0) - (distances[low] ?? 0);
  return length ? interpolate(a, b, (target - (distances[low] ?? 0)) / length) : a;
}
