/** What sets the routes apart, beyond the numbers that rank them. */

import type { Checkpoint, Route, TripPlan } from '../api/types';
import { formatDuration, formatMiles, formatNumber } from '../lib/format';
import { fuelCost } from '../state/preferences';
import { dangerousMiles } from '../trip/savedTrips';

interface Fact {
  name: string;
  /** One per route, in the order of the routes. Null where a service does not say. */
  values: (number | null)[];
  format: (value: number) => string;
}

const HOUR = 3600;

export function compareRoutes(
  { routes }: TripPlan,
  fuel: { milesPerGallon: number; dieselPrice: number },
): Fact[] {
  const each = (valueOf: (route: Route) => number | null) => routes.map(valueOf);
  const facts: Fact[] = [
    { name: 'Time', values: each((r) => r.travel_seconds), format: formatDuration },
    { name: 'Distance', values: each((r) => r.miles), format: formatMiles },
    {
      name: 'High risk or worse',
      values: each((r) => dangerousMiles(r.score)),
      format: formatMiles,
    },
    {
      name: 'Strongest gust',
      values: each((r) => highest(r, ({ weather }) => weather.gust_mph ?? weather.wind_mph)),
      format: (mph) => `${formatNumber(mph)} mph`,
    },
    {
      name: 'Coldest',
      values: each((r) => lowest(r, ({ weather }) => weather.temperature_f)),
      format: (degrees) => `${formatNumber(degrees)}°F`,
    },
    {
      name: 'Highest point',
      values: each((r) => highest(r, ({ elevation_ft }) => elevation_ft)),
      format: (feet) => `${formatNumber(feet)} ft`,
    },
    { name: 'Driving in the dark', values: each(darkDriving), format: formatDuration },
    {
      name: 'Diesel',
      values: each((r) => fuelCost(r.miles, fuel)),
      format: (dollars) => `$${formatNumber(dollars)}`,
    },
  ];
  return facts.filter(({ values }) => values.some((value) => value !== null));
}

/** Which of the values is best. None if they read the same, or if more is not simply worse. */
export function bestOf({ name, values, format }: Fact): number | null {
  if (name === 'Highest point') return null;
  const known = values.filter((value) => value !== null);
  if (new Set(known.map(format)).size < 2) return null;
  const best = name === 'Coldest' ? Math.max(...known) : Math.min(...known);
  return values.indexOf(best);
}

/** Time behind the wheel at night. Rest taken in the dark does not count. */
function darkDriving({ nights, rests, travel_seconds }: Route): number {
  const dark = nights.reduce(
    (sum, night) => sum + overlap(night.from_seconds, night.to_seconds, 0, travel_seconds),
    0,
  );
  const asleep = nights.reduce(
    (sum, night) =>
      sum +
      rests.reduce(
        (resting, { starts_after_seconds: start, seconds }) =>
          resting + overlap(night.from_seconds, night.to_seconds, start, start + seconds),
        0,
      ),
    0,
  );
  return Math.round((dark - asleep) / (HOUR / 6)) * (HOUR / 6);
}

const overlap = (a: number, b: number, c: number, d: number) =>
  Math.max(0, Math.min(b, d) - Math.max(a, c));

const known = (route: Route, valueOf: (point: Checkpoint) => number | null) =>
  route.checkpoints.map(valueOf).filter((value) => value !== null);

function highest(route: Route, valueOf: (point: Checkpoint) => number | null) {
  const values = known(route, valueOf);
  return values.length > 0 ? Math.max(...values) : null;
}

function lowest(route: Route, valueOf: (point: Checkpoint) => number | null) {
  const values = known(route, valueOf);
  return values.length > 0 ? Math.min(...values) : null;
}
