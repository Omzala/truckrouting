import {
  keepPreviousData,
  queryOptions,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import type { KeptPlan } from '../routes/KeptNotice';
import { toShareHash, type TripRequest } from '../trip/tripRequest';
import { ApiError, getJson, postJson } from './client';
import { askOrRecall, keep, recall } from './kept';
import type {
  Corridor,
  FreightOutlook,
  OfficialWarning,
  Place,
  RiskRules,
  Route,
  RoutePreview,
  TripPlan,
} from './types';

const MINUTE = 60_000;

/**
 * Plans a trip in two steps. The routes are known within a few seconds, and are worth looking at
 * while the weather along them is still being checked. Null means that nothing was submitted yet.
 */
export function useTripPlan(trip: TripRequest | null) {
  const id = keptId(trip);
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
    queryFn: async ({ signal }) => {
      const answer = await postJson<TripPlan>('/trips/', toBody(trip), signal);
      if (id !== null) void keep(id, 'plan', answer).catch(() => undefined);
      return answer;
    },
  });

  // The server can't plan this trip now, but it may have before.
  const problem = routes.error ?? plan.error;
  const recalled = useQuery({
    queryKey: ['kept', id],
    enabled: problem !== null && id !== null,
    gcTime: 0,
    retry: false,
    queryFn: () => recall<TripPlan>(id ?? '', 'plan').catch(() => null),
  });
  // It stays on screen until there is a new one, so that nothing vanishes when the signal is back.
  const kept = recalled.data && (problem || !plan.data) ? recalled.data : null;

  return {
    preview: routes.data,
    plan: kept?.answer ?? plan.data,
    kept: kept && { at: kept.at, because: whyKept(problem) },
    isOutdated: plan.isPlaceholderData && !kept,
    error: kept ? null : problem,
    isPlanning: routes.isFetching || plan.isFetching || (problem !== null && recalled.isFetching),
  };
}

function whyKept(problem: Error | null): KeptPlan['because'] {
  if (problem === null) return 'refreshing';
  if (!(problem instanceof ApiError)) return 'no-answer';
  if (problem.code === 'offline') return 'no-signal';
  return 'departure' in problem.fields ? 'under-way' : 'no-answer';
}

/** The name under which a trip is kept. Null for a drill, which is no use on a real road. */
export const keptId = (trip: TripRequest | null) =>
  trip === null || trip.stormDrill ? null : toShareHash({ ...trip, deliverBy: null });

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
    driven_hours: trip.drivenHours,
    waited_hours: trip.waitedHours,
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
export function useCorridor(trip: TripRequest | null, token: string | undefined) {
  return useQuery({
    queryKey: ['corridor', token],
    enabled: token !== undefined,
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      askOrRecall(keptId(trip), 'corridor', () =>
        getJson<Corridor>('/corridor/', { token: token ?? '' }, signal),
      ),
  });
}

export interface RouteWarnings {
  /** Undefined while they are being looked up. */
  data: OfficialWarning[] | undefined;
  isError: boolean;
}

/**
 * Official warnings on each route, by its id. A simulated trip has none, and no token to ask with.
 */
export function useWarnings(
  trip: TripRequest | null,
  routes: Route[],
): Record<string, RouteWarnings | undefined> {
  const results = useQueries({
    queries: routes.map(({ id, warnings_token: token }) => ({
      queryKey: ['warnings', token],
      enabled: token !== null,
      staleTime: 5 * MINUTE,
      refetchInterval: 10 * MINUTE,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        askOrRecall(keptId(trip), `warnings-${id}`, async () => {
          const params = { token: token ?? '' };
          return (await getJson<{ warnings: OfficialWarning[] }>('/warnings/', params, signal))
            .warnings;
        }),
    })),
  });
  return Object.fromEntries(
    routes.map(({ id }, i) => [
      id,
      { data: results[i]?.data, isError: results[i]?.isError ?? false },
    ]),
  );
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
