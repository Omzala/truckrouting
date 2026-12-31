/** Where a driver is by now, to plan the rest of their trip from there. */

import { fetchPlaceAt } from '../api/queries';
import type { Place, TripPlan } from '../api/types';
import { truckAt, type Journey } from '../lib/journey';

/** Their real position if they share it, and otherwise where the plan has them. */
export async function whereNow(plan: TripPlan, journey: Journey): Promise<Place | null> {
  const position = await currentPosition().catch(() => null);
  if (position) {
    const { latitude: lat, longitude: lon } = position.coords;
    const place = await fetchPlaceAt(lat, lon).catch(() => undefined);
    if (place) return { ...place, lat, lon };
  }
  return whereByPlan(plan, journey, new Date());
}

/** Null once the plan has the truck at its destination. */
export function whereByPlan(plan: TripPlan, journey: Journey, now: Date): Place | null {
  const seconds = Math.max(0, (now.getTime() - Date.parse(plan.departure)) / 1000);
  const { position, mile, state } = truckAt(journey, seconds);
  if (state === 'arrived') return null;
  const passed = journey.route.checkpoints.findLast((checkpoint) => checkpoint.mile <= mile);
  if (!passed) return null;
  const [lon, lat] = position;
  return {
    label: passed.near ?? `Mile ${Math.round(mile)}`,
    detail: '',
    lat: round(lat),
    lon: round(lon),
    timezone: passed.timezone,
  };
}

/** To about a metre. */
const round = (degrees: number) => Math.round(degrees * 1e5) / 1e5;

const currentPosition = () =>
  new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      timeout: 8_000,
      maximumAge: 60_000,
    });
  });
