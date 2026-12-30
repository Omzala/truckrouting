/** Finds a clear spot on each route for its label. */

import type { Journey } from '../lib/journey';
import { toMercator, type LonLat } from '../lib/geo';

const SAMPLES = 60;

/** For each route, the point in its middle part that is furthest from every other route. */
export function calloutPositions(journeys: Journey[]): LonLat[] {
  const samples = journeys.map(({ points }) =>
    Array.from({ length: SAMPLES + 1 }, (_, i) => {
      const point = points[Math.round((i / SAMPLES) * (points.length - 1))] ?? [0, 0];
      return { point, at: toMercator(point) };
    }),
  );

  return samples.map((own, route) => {
    const others = samples.filter((_, i) => i !== route).flat();
    const middle = own.slice(SAMPLES * 0.2, SAMPLES * 0.8);
    let best = middle[Math.floor(middle.length / 2)]?.point ?? [0, 0];
    let bestClearance = 0;
    for (const { point, at } of middle) {
      const clearance = Math.min(
        ...others.map((other) => Math.hypot(at[0] - other.at[0], at[1] - other.at[1])),
      );
      if (Number.isFinite(clearance) && clearance > bestClearance) {
        [best, bestClearance] = [point, clearance];
      }
    }
    return best;
  });
}
