import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { TripRequest } from '../trip/tripRequest';
import { getJson, postJson } from './client';
import type { Corridor, Place, RiskRules, RoutePreview, TripPlan } from './types';

const MINUTE = 60_000;

/**
 * Plans a trip in two steps. The routes are known within a few seconds, and are worth looking at
 * while the weather along them is still being checked. Null means that nothing was submitted yet.
 */
export function useTripPlan(trip: TripRequest | null) {
  const routes = useQuery({
    queryKey: ['routes', trip],
    enabled: trip !== null,
    staleTime: 15 * MINUTE,
    queryFn: async ({ signal }) =>
      (await postJson<{ routes: RoutePreview[] }>('/routes/', toBody(trip), signal)).routes,
  });
  const plan = useQuery<TripPlan>({
    queryKey: ['trip', trip],
    enabled: routes.isSuccess,
    staleTime: 15 * MINUTE,
    // After a change of time or load, the old plan stays on screen until the new one is ready.
    placeholderData: (previous, query) =>
      sameEnds(query?.queryKey[1] as TripRequest | null | undefined, trip) ? previous : undefined,
    queryFn: ({ signal }) => postJson<TripPlan>('/trips/', toBody(trip), signal),
  });

  return {
    preview: routes.data,
    plan: plan.data,
    isOutdated: plan.isPlaceholderData,
    error: routes.error ?? plan.error,
    isPlanning: routes.isFetching || plan.isFetching,
  };
}

function toBody(trip: TripRequest | null) {
  if (!trip) throw new Error('No trip to plan');
  const { origin, destination } = trip;
  return {
    origin: { lat: origin.lat, lon: origin.lon },
    destination: { lat: destination.lat, lon: destination.lon },
    departure: trip.departure,
    load_lb: trip.loadLb,
    interval_miles: trip.intervalMiles,
    rest_breaks: trip.restBreaks,
    storm_drill: trip.stormDrill,
  };
}

const sameEnds = (a: TripRequest | null | undefined, b: TripRequest | null) =>
  a?.origin.label === b?.origin.label && a?.destination.label === b?.destination.label;

/** The heatmap's data. Loads after the plan, so routes never wait for it. */
export function useCorridor(token: string | undefined) {
  return useQuery({
    queryKey: ['corridor', token],
    enabled: token !== undefined,
    staleTime: Infinity,
    queryFn: ({ signal }) => getJson<Corridor>('/corridor/', { token: token ?? '' }, signal),
  });
}

export function usePlaceSearch(text: string) {
  const query = text.trim();
  return useQuery({
    queryKey: ['places', query.toLowerCase()],
    enabled: query.length >= 2,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) =>
      (await getJson<{ places: Place[] }>('/places/', { q: query }, signal)).places,
  });
}

export async function fetchPlaceAt(lat: number, lon: number): Promise<Place | undefined> {
  const params = { lat: lat.toFixed(5), lon: lon.toFixed(5) };
  return (await getJson<{ places: Place[] }>('/places/nearby/', params)).places[0];
}

export function useRiskRules() {
  return useQuery({
    queryKey: ['risk-rules'],
    staleTime: Infinity,
    queryFn: ({ signal }) => getJson<RiskRules>('/risk-rules/', {}, signal),
  });
}
