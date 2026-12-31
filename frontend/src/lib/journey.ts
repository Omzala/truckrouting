/** Where a truck is at any moment of its trip, rest stops included. */

import type { Checkpoint, Route } from '../api/types';
import { decodePolyline, interpolate, mercatorWidthMiles, toMercator, type LonLat } from './geo';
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

/**
 * What a driver has done since their last ten hours off, some way into a trip. `before` is what they
 * had done when it began.
 */
export function shiftAt(
  { route }: Journey,
  seconds: number,
  before: { drivenHours: number; waitedHours: number },
) {
  const begun = route.rests.filter(({ starts_after_seconds }) => starts_after_seconds < seconds);
  const night = begun.findLast(({ kind }) => kind === 'off_duty');
  // Someone who breaks off their night has not had one, but has not driven since it began either.
  const isRested = night && night.starts_after_seconds + night.seconds <= seconds;
  const now = night && !isRested ? night.starts_after_seconds : seconds;
  const since = isRested ? night.starts_after_seconds + night.seconds : 0;
  const waited = begun
    .filter(({ starts_after_seconds: start }) => start >= since && start < now)
    .reduce((sum, rest) => sum + Math.min(rest.seconds, now - rest.starts_after_seconds), 0);
  const start = isRested ? { drivenHours: 0, waitedHours: 0 } : before;
  return {
    drivenHours: start.drivenHours + (now - since - waited) / 3600,
    waitedHours: start.waitedHours + waited / 3600,
  };
}

/** Where on the route someone is, from their position on Earth. */
export function placeOnRoute({ points, distances, knots, route }: Journey, position: LonLat) {
  const [x, y] = toMercator(position);
  let nearest = Infinity;
  let travelled = 0;
  points.forEach((point, i) => {
    const next = points[i + 1];
    if (!next) return;
    const [ax, ay] = toMercator(point);
    const [bx, by] = toMercator(next);
    const lengthSquared = (bx - ax) ** 2 + (by - ay) ** 2;
    const along = lengthSquared ? ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / lengthSquared : 0;
    const share = Math.min(1, Math.max(0, along));
    const away = Math.hypot(x - ax - share * (bx - ax), y - ay - share * (by - ay));
    if (away >= nearest) return;
    nearest = away;
    const start = distances[i] ?? 0;
    travelled = start + ((distances[i + 1] ?? start) - start) * share;
  });

  // The knots know time and miles at some points of the line. Between two of them, share it out.
  const after = knots.findIndex(({ vertex }) => (distances[vertex] ?? 0) > travelled);
  const to = knots[after] ?? knots.at(-1);
  const from = knots[after - 1] ?? to;
  const [start, end] = [from, to].map((knot) => distances[knot?.vertex ?? 0] ?? 0) as [
    number,
    number,
  ];
  const share = end > start ? (travelled - start) / (end - start) : 1;
  const between = (a = 0, b = 0) => a + (b - a) * share;
  return {
    mile: between(from?.mile, to?.mile),
    seconds: Math.min(between(from?.seconds, to?.seconds), route.travel_seconds),
    milesAway: nearest * mercatorWidthMiles(y),
  };
}

/** Compass direction of the road ahead of the truck, smoothed over the next few miles. */
export function headingAt(journey: Journey, mile: number): number {
  const total = journey.route.miles;
  const reach = Math.min(8, total / 4);
  const [fromX, fromY] = toMercator(pointAtShare(journey, Math.min(mile, total - reach) / total));
  const [toX, toY] = toMercator(pointAtShare(journey, Math.min(mile + reach, total) / total));
  return (Math.atan2(toX - fromX, fromY - toY) * 180) / Math.PI;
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
