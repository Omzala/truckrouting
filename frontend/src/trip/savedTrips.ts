/**
 * The trips a driver planned last, kept in this browser only.
 *
 * Each remembers how it looked, so that opening it again can say what the forecast has changed.
 */

import { create } from 'zustand';

import { discard } from '../api/kept';
import { keptId } from '../api/queries';
import type { Score, TripPlan } from '../api/types';
import { fromLocalTime } from '../lib/localTime';
import { RISK_LEVELS, type RiskLevel } from '../lib/risk';
import { fromShareHash, toShareHash, type TripRequest } from './tripRequest';

const KEY = 'haulcast.trips';
const MOST = 5;

export interface Verdict {
  routeId: string;
  worst: RiskLevel;
  dangerousMiles: number;
  checkedAt: string;
  /** When the slowest of the routes arrives. Until then, the driver may be on the way. */
  endsAt?: string;
}

export interface SavedTrip {
  /** The trip as a share link, which already knows how to be checked. */
  hash: string;
  verdict: Verdict;
}

interface Store {
  trips: SavedTrip[];
  /** What the forecast has changed since the trip on screen was last looked at. */
  change: string | null;
  /** Remembers how a trip looks now, and compares that with how it looked before. */
  save: (trip: TripRequest, plan: TripPlan) => void;
  forget: (hash: string) => void;
}

export const useSavedTrips = create<Store>()((set, get) => ({
  trips: load(),
  change: null,
  save: (trip, plan) => {
    const hash = toShareHash(trip);
    const verdict = verdictOf(plan);
    const before = get().trips.find((saved) => saved.hash === hash)?.verdict;
    const others = get().trips.filter((saved) => !isSameJourney(saved.hash, trip));
    const trips = [{ hash, verdict }, ...others].slice(0, MOST);
    store(trips);
    set({ trips, change: before ? describeChange(before, verdict) : null });
  },
  forget: (hash) => {
    const id = keptId(fromShareHash(hash));
    if (id !== null) void discard(id).catch(() => undefined);
    const trips = get().trips.filter((saved) => saved.hash !== hash);
    store(trips);
    set({ trips });
  },
}));

export function verdictOf(plan: TripPlan): Verdict {
  const best = plan.routes.find(({ id }) => id === plan.recommendation.route_id);
  return {
    routeId: plan.recommendation.route_id,
    worst: best?.worst ?? 'low',
    dangerousMiles: best ? dangerousMiles(best.score) : 0,
    checkedAt: new Date().toISOString(),
    endsAt: plan.routes.map(({ arrival }) => arrival).reduce((a, b) => (a > b ? a : b)),
  };
}

export const dangerousMiles = ({ no_travel_miles, severe_miles, high_miles }: Score) =>
  no_travel_miles + severe_miles + high_miles;

/** What the forecast has changed since a trip was last checked. Null if nothing worth saying. */
export function describeChange(before: Verdict, now: Verdict): string | null {
  const change = RISK_LEVELS.indexOf(now.worst) - RISK_LEVELS.indexOf(before.worst);
  const miles = now.dangerousMiles - before.dangerousMiles;
  if (before.routeId !== now.routeId) {
    return `The best route is now ${now.routeId}. It was ${before.routeId}.`;
  }
  if (change === 0 && miles === 0) return null;
  const isWorse = change > 0 || (change === 0 && miles > 0);
  return `The forecast got ${isWorse ? 'worse' : 'better'}: ${now.dangerousMiles} dangerous miles, and ${before.dangerousMiles} before.`;
}

/** Planning the same journey again, for another hour or load, replaces it instead of adding one. */
function isSameJourney(hash: string, trip: TripRequest): boolean {
  const saved = fromShareHash(hash);
  return (
    saved?.origin.label === trip.origin.label && saved.destination.label === trip.destination.label
  );
}

/** Whether a driver has left and not arrived yet, if they took one of the routes. */
export function isUnderWay(trip: TripRequest, { endsAt }: Verdict, now = new Date()): boolean {
  const left = fromLocalTime(trip.departure, trip.origin.timezone);
  return left < now && endsAt !== undefined && now < new Date(endsAt);
}

function load(): SavedTrip[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isSavedTrip).slice(0, MOST) : [];
  } catch {
    return [];
  }
}

function store(trips: SavedTrip[]): void {
  localStorage.setItem(KEY, JSON.stringify(trips));
}

/** Storage can hold what an older version of the app left there, or anything else. */
function isSavedTrip(value: unknown): value is SavedTrip {
  const { hash, verdict } = (value ?? {}) as Partial<SavedTrip>;
  return (
    typeof hash === 'string' &&
    fromShareHash(hash) !== null &&
    RISK_LEVELS.some((level) => level === verdict?.worst) &&
    typeof verdict?.dangerousMiles === 'number' &&
    !Number.isNaN(Date.parse(verdict.checkedAt))
  );
}
