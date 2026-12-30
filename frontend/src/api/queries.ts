import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { TripRequest } from '../trip/tripRequest';
import { getJson, postJson } from './client';
import type { Corridor, Place, RiskRules, TripPlan } from './types';

const MINUTE = 60_000;

/** Plans a trip. Null means that nothing has been submitted yet. */
export function useTripPlan(trip: TripRequest | null) {
  return useQuery({
    queryKey: ['trip', trip],
    enabled: trip !== null,
    staleTime: 15 * MINUTE,
    // Keep the old plan on screen while a changed one loads.
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => {
      if (!trip) throw new Error('No trip to plan');
      const { origin, destination } = trip;
      return postJson<TripPlan>(
        '/trips/',
        {
          origin: { lat: origin.lat, lon: origin.lon },
          destination: { lat: destination.lat, lon: destination.lon },
          departure: trip.departure,
          load_lb: trip.loadLb,
          interval_miles: trip.intervalMiles,
          rest_breaks: trip.restBreaks,
          storm_drill: trip.stormDrill,
        },
        signal,
      );
    },
  });
}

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
