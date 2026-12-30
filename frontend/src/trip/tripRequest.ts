/** What the driver asks for, how it is checked, and how it travels in a shared link. */

import type { Place } from '../api/types';

export const INTERVALS = [10, 25, 50] as const;
export type Interval = (typeof INTERVALS)[number];
export const CLOSEST_INTERVAL = INTERVALS[0];

export const MAX_LOAD_LB = 80_000;
export const MAX_DAYS_AHEAD = 7;

export interface TripRequest {
  origin: Place;
  destination: Place;
  /** "2026-12-30T08:00", on the clock at the origin. */
  departure: string;
  loadLb: number;
  intervalMiles: Interval;
  restBreaks: boolean;
  stormDrill: boolean;
}

/** The form while it is being filled in. */
export interface TripDraft extends Omit<TripRequest, 'origin' | 'destination'> {
  origin: Place | null;
  destination: Place | null;
}

export type DraftErrors = Partial<Record<keyof TripDraft, string>>;

export function emptyDraft(): TripDraft {
  return {
    origin: null,
    destination: null,
    departure: nextDeparture(),
    loadLb: 42_000,
    intervalMiles: 25,
    restBreaks: true,
    stormDrill: false,
  };
}

export function checkDraft(draft: TripDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.origin) errors.origin = 'Pick a starting place from the list.';
  if (!draft.destination) errors.destination = 'Pick a destination from the list.';
  if (!isLocalTime(draft.departure)) errors.departure = 'Choose a date and time.';
  if (!Number.isInteger(draft.loadLb) || draft.loadLb < 1 || draft.loadLb > MAX_LOAD_LB) {
    errors.loadLb = `Enter a weight from 1 to ${MAX_LOAD_LB.toLocaleString('en-US')} lb.`;
  }
  return errors;
}

export function toRequest(draft: TripDraft): TripRequest | null {
  const { origin, destination } = draft;
  if (!origin || !destination || Object.keys(checkDraft(draft)).length > 0) return null;
  return { ...draft, origin, destination };
}

/** The next quarter hour, on the clock at `timeZone` (by default the driver's own). */
export function nextDeparture(timeZone?: string, now = new Date()): string {
  const quarter = 15 * 60_000;
  return toLocalTime(new Date(Math.ceil(now.getTime() / quarter) * quarter), timeZone);
}

/** A moment as wall-clock time, in the format of a date and time field. */
export function toLocalTime(moment: Date, timeZone?: string): string {
  // Swedish dates happen to be ISO dates: "2026-12-30 08:00".
  const text = moment.toLocaleString('sv-SE', {
    ...(timeZone ? { timeZone } : {}),
    dateStyle: 'short',
    timeStyle: 'short',
  });
  return text.replace(' ', 'T');
}

/**
 * Trips are shared in the part of the address after "#". Browsers never send that part to a
 * server, so where a driver is going stays out of every access log along the way.
 */
export function toShareHash(trip: TripRequest): string {
  const params = new URLSearchParams({
    from: packPlace(trip.origin),
    to: packPlace(trip.destination),
    depart: trip.departure,
    load: String(trip.loadLb),
    every: String(trip.intervalMiles),
  });
  if (!trip.restBreaks) params.set('rest', 'no');
  if (trip.stormDrill) params.set('storm', 'yes');
  return `#${params.toString()}`;
}

/** Reads a shared link. Anything malformed is ignored, because anyone can write a link. */
export function fromShareHash(hash: string): TripRequest | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const interval = INTERVALS.find((miles) => String(miles) === params.get('every'));
  return toRequest({
    origin: unpackPlace(params.get('from')),
    destination: unpackPlace(params.get('to')),
    departure: params.get('depart') ?? '',
    loadLb: Number(params.get('load')),
    intervalMiles: interval ?? 25,
    restBreaks: params.get('rest') !== 'no',
    stormDrill: params.get('storm') === 'yes',
  });
}

const packPlace = (place: Place) =>
  [place.lat, place.lon, place.timezone, place.label].map(String).join('~');

function unpackPlace(packed: string | null): Place | null {
  const [lat, lon, timezone, ...label] = packed?.split('~') ?? [];
  const place = {
    label: label.join('~').slice(0, 120),
    detail: '',
    lat: Number(lat),
    lon: Number(lon),
    timezone: timezone ?? '',
  };
  const isComplete =
    place.label && lat && lon && Number.isFinite(place.lat) && Number.isFinite(place.lon);
  return isComplete && isTimeZone(place.timezone) ? place : null;
}

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return name !== '';
  } catch {
    return false;
  }
}

function isLocalTime(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text) && !Number.isNaN(Date.parse(text));
}
