import { keepPreviousData, queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';

import type { TripRequest } from '../trip/tripRequest';
import { getJson, postJson } from './client';
import type {
  Corridor,
  FreightOutlook,
  OfficialWarning,
  Place,
  RiskRules,
  RoutePreview,
  TripPlan,
} from './types';

const MINUTE = 60_000;

/**
 * Plans a trip in two steps. The routes are known within a few seconds, and are worth looking at
 * while the weather along them is still being checked. Null means that nothing was submitted yet.
 */
export function useTripPlan(trip: TripRequest | null) {
  const routes = useQuery({
    queryKey: ['routes', planKey(trip)],
    enabled: trip !== null,
    staleTime: 15 * MINUTE,
    queryFn: async ({ signal }) =>
      (await postJson<{ routes: RoutePreview[] }>('/routes/', toBody(trip), signal)).routes,
  });
  const plan = useQuery<TripPlan>({
    queryKey: ['trip', planKey(trip)],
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
    height_ft: trip.heightFt,
    hazmat: trip.hazmat,
    interval_miles: trip.intervalMiles,
    rest_breaks: trip.restBreaks,
    storm_drill: trip.stormDrill,
    drill_departure: trip.drillDeparture,
    stop: trip.stop && {
      route_id: trip.stop.routeId,
      mile: trip.stop.mile,
      hours: trip.stop.hours,
    },
  };
}

/** What the server is asked about. A deadline is only compared here, so it plans nothing anew. */
const planKey = (trip: TripRequest | null) => trip && { ...trip, deliverBy: null };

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

/** Official warnings on one route. A simulated trip has none, and no token to ask with. */
export function useWarnings(token: string | null | undefined) {
  return useQuery({
    queryKey: ['warnings', token],
    enabled: Boolean(token),
    staleTime: 5 * MINUTE,
    refetchInterval: 10 * MINUTE,
    queryFn: async ({ signal }) =>
      (await getJson<{ warnings: OfficialWarning[] }>('/warnings/', { token: token ?? '' }, signal))
        .warnings,
  });
}

/** How rough the country's freight corridors will be in the next day, for the start page. */
export function useFreightOutlook(isWanted: boolean) {
  return useQuery({
    queryKey: ['freight'],
    enabled: isWanted,
    staleTime: 30 * MINUTE,
    queryFn: ({ signal }) => getJson<FreightOutlook>('/freight/', {}, signal),
  });
}

const MIN_SEARCH_LENGTH = 2;

const placesMatching = (text: string) =>
  queryOptions({
    queryKey: ['places', text.trim().toLowerCase()],
    enabled: text.trim().length >= MIN_SEARCH_LENGTH,
    staleTime: Infinity,
    queryFn: async ({ signal }) =>
      (await getJson<{ places: Place[] }>('/places/', { q: text.trim() }, signal)).places,
  });

/** Suggestions for what has been typed so far. */
export function usePlaceSearch(text: string) {
  return useQuery({ ...placesMatching(text), placeholderData: keepPreviousData });
}

/** Finds the best match for a finished text, without waiting for the suggestions to show. */
export function useBestMatch() {
  const queryClient = useQueryClient();
  return async (text: string): Promise<Place | undefined> => {
    if (text.trim().length < MIN_SEARCH_LENGTH) return undefined;
    return (await queryClient.query(placesMatching(text)))[0];
  };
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
