/** What the driver asks for, how it is checked, and how it travels in a shared link. */

import type { Place } from '../api/types';
import { isLocalTime, nextQuarterHour } from '../lib/localTime';

export const INTERVALS = [10, 25, 50] as const;
export type Interval = (typeof INTERVALS)[number];
export const CLOSEST_INTERVAL = INTERVALS[0];

export const MAX_LOAD_LB = 80_000;
export const MAX_DAYS_AHEAD = 7;

/** Trailer heights in use, in feet. Most are 13 ft 6 in, and some western states allow 14 ft. */
export const HEIGHTS = [
  { feet: 12.5, label: '12′ 6″' },
  { feet: 13, label: '13′ 0″' },
  { feet: 13.5, label: '13′ 6″' },
  { feet: 14, label: '14′ 0″' },
] as const;
const STANDARD_HEIGHT = 13.5;

/** The limits of a driver's shift in the United States. */
export const MAX_DRIVEN_HOURS = 11;
export const MAX_SHIFT_HOURS = 14;
const NIGHT_HOURS = 10;

/** A stop on one of the routes, to let bad weather pass. */
export interface TripStop {
  routeId: string;
  mile: number;
  hours: number;
}

export interface TripRequest {
  origin: Place;
  destination: Place;
  /** "2026-12-30T08:00", on the clock at the origin. */
  departure: string;
  /** When the load is due, on the clock at the destination. Null if there is no appointment. */
  deliverBy: string | null;
  loadLb: number;
  heightFt: number;
  hazmat: boolean;
  intervalMiles: Interval;
  restBreaks: boolean;
  /** Hours at the wheel since the last ten hours off, before this trip. */
  drivenHours: number;
  /** Other hours since then. They count towards the 14 hours of a shift. */
  waitedHours: number;
  stormDrill: boolean;
  /**
   * The departure that the simulated storm was first placed for. It stays there when the trip is
   * planned again for later, or the storm would follow the truck and could never be avoided.
   */
  drillDeparture: string | null;
  stop: TripStop | null;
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
    departure: nextQuarterHour(),
    deliverBy: null,
    loadLb: 42_000,
    heightFt: STANDARD_HEIGHT,
    hazmat: false,
    intervalMiles: 25,
    restBreaks: true,
    drivenHours: 0,
    waitedHours: 0,
    stormDrill: false,
    drillDeparture: null,
    stop: null,
  };
}

export function checkDraft(draft: TripDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.origin) errors.origin = 'Pick a starting place from the list.';
  if (!draft.destination) errors.destination = 'Pick a destination from the list.';
  if (!isLocalTime(draft.departure)) errors.departure = 'Choose a date and time.';
  if (draft.deliverBy !== null && !isLocalTime(draft.deliverBy)) {
    errors.deliverBy = 'Choose a date and time, or clear this.';
  }
  if (!Number.isInteger(draft.loadLb) || draft.loadLb < 1 || draft.loadLb > MAX_LOAD_LB) {
    errors.loadLb = `Enter a weight from 1 to ${MAX_LOAD_LB.toLocaleString('en-US')} lb.`;
  }
  if (!(draft.drivenHours >= 0 && draft.drivenHours <= MAX_DRIVEN_HOURS)) {
    errors.drivenHours = `Enter 0 to ${MAX_DRIVEN_HOURS} hours.`;
  }
  return errors;
}

export function toRequest(draft: TripDraft): TripRequest | null {
  const { origin, destination } = draft;
  if (!origin || !destination || Object.keys(checkDraft(draft)).length > 0) return null;
  return { ...draft, origin, destination };
}

/** The same trip at another time. A stop was planned for the weather at the old one. */
export function leavingAt(trip: TripRequest, departure: string): TripRequest {
  const waited = (Date.parse(departure) - Date.parse(trip.departure)) / 3_600_000;
  return {
    ...trip,
    departure,
    stop: null,
    drillDeparture: drillOf(trip),
    ...shiftAfter(trip, waited),
  };
}

/** Waiting uses up a shift that has begun, until it is long enough to be a night's rest. */
function shiftAfter({ drivenHours, waitedHours }: TripRequest, hours: number) {
  if (drivenHours === 0 || hours >= NIGHT_HOURS) return { drivenHours: 0, waitedHours: 0 };
  return {
    drivenHours,
    waitedHours: Math.min(MAX_SHIFT_HOURS, waitedHours + Math.max(0, hours)),
  };
}

export function stoppingAt(trip: TripRequest, stop: TripStop | null): TripRequest {
  return { ...trip, stop, drillDeparture: drillOf(trip) };
}

const drillOf = (trip: TripRequest) =>
  trip.stormDrill ? (trip.drillDeparture ?? trip.departure) : null;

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
  if (trip.deliverBy) params.set('by', trip.deliverBy);
  if (trip.heightFt !== STANDARD_HEIGHT) params.set('height', String(trip.heightFt));
  if (trip.hazmat) params.set('hazmat', 'yes');
  if (!trip.restBreaks) params.set('rest', 'no');
  if (trip.drivenHours > 0) params.set('driven', String(trip.drivenHours));
  if (trip.waitedHours > 0) params.set('waited', String(trip.waitedHours));
  if (trip.stormDrill) params.set('storm', trip.drillDeparture ?? 'yes');
  if (trip.stop) params.set('stop', Object.values(trip.stop).join('~'));
  return `#${params.toString()}`;
}

/** Reads a shared link. Anything malformed is ignored, because anyone can write a link. */
export function fromShareHash(hash: string): TripRequest | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const interval = INTERVALS.find((miles) => String(miles) === params.get('every'));
  const height = HEIGHTS.find(({ feet }) => String(feet) === params.get('height'));
  const storm = params.get('storm');
  return toRequest({
    origin: unpackPlace(params.get('from')),
    destination: unpackPlace(params.get('to')),
    departure: params.get('depart') ?? '',
    deliverBy: timeOrNull(params.get('by')),
    loadLb: Number(params.get('load')),
    heightFt: height?.feet ?? STANDARD_HEIGHT,
    hazmat: params.get('hazmat') === 'yes',
    intervalMiles: interval ?? 25,
    restBreaks: params.get('rest') !== 'no',
    drivenHours: hoursOrZero(params.get('driven'), MAX_DRIVEN_HOURS),
    waitedHours: hoursOrZero(params.get('waited'), MAX_SHIFT_HOURS),
    stormDrill: storm === 'yes' || timeOrNull(storm) !== null,
    drillDeparture: timeOrNull(storm),
    stop: unpackStop(params.get('stop')),
  });
}

const timeOrNull = (text: string | null) => (text !== null && isLocalTime(text) ? text : null);

function hoursOrZero(text: string | null, most: number): number {
  const hours = Number(text);
  return hours >= 0 && hours <= most ? hours : 0;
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

function unpackStop(packed: string | null): TripStop | null {
  const [routeId = '', mile, hours] = packed?.split('~') ?? [];
  const stop = { routeId, mile: Number(mile), hours: Number(hours) };
  const isValid = /^[ABC]$/.test(routeId) && stop.mile >= 1 && stop.hours >= 1 && stop.hours <= 12;
  return isValid ? stop : null;
}

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return name !== '';
  } catch {
    return false;
  }
}
