/**
 * Reads a trip that was typed in one line, the way a driver would say it:
 * "Chicago to Denver tomorrow 6am, 42k".
 */

import { toLocalTime } from '../lib/localTime';

export interface TypedTrip {
  from: string | null;
  to: string | null;
  departure: Departure | null;
  loadLb: number | null;
}

/** When to leave, before it is known in which time zone. */
export type Departure =
  | { hoursFromNow: number }
  | {
      /** Days after today, or a day of the week from 0, Sunday. Null is the next time it comes. */
      day: { offset: number } | { weekday: number } | null;
      hour: number;
      minute: number;
    };

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const POUNDS_PER_TON = 2000;
/** Someone who names a day but no time usually means the morning. */
const MORNING = 8;

const LOAD =
  /\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|lbs?|pounds?|tons?)\b(?:\s*(?:lbs?|pounds?))?/i;
const FROM_NOW = /\bin\s+(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|days?|d)\b/i;
const DAY =
  /\b(today|tonight|tomorrow|(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?)\b/i;
const CLOCK =
  /\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b|\b([01]?\d|2[0-3]):([0-5]\d)\b|\b(noon|midnight|now)\b/i;
const FILLERS = /(?:^|\s)(?:at|on|with|leaving|departing|carrying|hauling)(?=\s|$)/gi;

export function parseTrip(text: string): TypedTrip {
  let rest = ` ${text.replace(/[→➔]/g, ' to ')} `;
  /** Finds a pattern and takes it out, so that what is left in the end is the two places. */
  const take = (pattern: RegExp) => {
    const found = pattern.exec(rest);
    if (found) rest = `${rest.slice(0, found.index)} ${rest.slice(found.index + found[0].length)}`;
    return found;
  };

  const loadLb = readLoad(take(LOAD));
  const fromNow = take(FROM_NOW);
  const departure = fromNow ? readFromNow(fromNow) : readDeparture(take(DAY), take(CLOCK));

  const places = rest
    .replace(FILLERS, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,]*(?:from\s)?|[\s,]+$/gi, '');
  // "Fort Worth to Des Moines": split at the first "to" that stands alone.
  const [from = '', ...to] = places.split(/\s+to(?:\s+|$)/i);
  return { from: tidy(from), to: tidy(to.join(' to ')), departure, loadLb };
}

/** The departure on the clock where the trip starts. */
export function departureTime(departure: Departure, timeZone: string, now = new Date()): string {
  if ('hoursFromNow' in departure) {
    return toLocalTime(new Date(now.getTime() + departure.hoursFromNow * 3_600_000), timeZone);
  }
  const { day, hour, minute } = departure;
  const today = toLocalTime(now, timeZone).slice(0, 10);
  const on = (days: number) => {
    const date = new Date(`${today}T00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    const clock = [hour, minute].map((part) => String(part).padStart(2, '0')).join(':');
    return `${date.toISOString().slice(0, 10)}T${clock}`;
  };
  if (day && 'offset' in day) return on(day.offset);
  const isPast = on(0) <= toLocalTime(now, timeZone);
  if (!day) return on(isPast ? 1 : 0);
  const ahead = (day.weekday - new Date(`${today}T00:00Z`).getUTCDay() + 7) % 7;
  return on(ahead === 0 && isPast ? 7 : ahead);
}

function readLoad(found: RegExpExecArray | null): number | null {
  if (!found) return null;
  const amount = Number(found[1]?.replaceAll(',', ''));
  const unit = found[2]?.toLowerCase() ?? '';
  return Math.round(amount * (unit === 'k' ? 1000 : unit.startsWith('ton') ? POUNDS_PER_TON : 1));
}

function readFromNow([, amount, unit]: RegExpExecArray): Departure {
  return { hoursFromNow: Number(amount) * (unit?.toLowerCase().startsWith('d') ? 24 : 1) };
}

function readDeparture(
  dayWord: RegExpExecArray | null,
  clock: RegExpExecArray | null,
): Departure | null {
  if (!dayWord && !clock) return null;
  const word = dayWord?.[1]?.toLowerCase();
  if (clock?.[6]?.toLowerCase() === 'now') return { hoursFromNow: 0 };
  const day =
    word === undefined
      ? null
      : word === 'tomorrow'
        ? { offset: 1 }
        : word === 'today' || word === 'tonight'
          ? { offset: 0 }
          : { weekday: WEEKDAYS.indexOf(word.slice(0, 3)) };
  if (!clock) return { day, hour: word === 'tonight' ? 20 : MORNING, minute: 0 };
  return { day, ...readClock(clock) };
}

function readClock(clock: RegExpExecArray): { hour: number; minute: number } {
  const [, hour12, minute12, half, hour24, minute24, word] = clock;
  if (word) return { hour: word.toLowerCase() === 'noon' ? 12 : 0, minute: 0 };
  if (hour24 !== undefined) return { hour: Number(hour24), minute: Number(minute24) };
  const isAfternoon = half?.toLowerCase() === 'pm';
  return { hour: (Number(hour12) % 12) + (isAfternoon ? 12 : 0), minute: Number(minute12 ?? 0) };
}

const tidy = (place: string) => place.replace(/^[\s,]+|[\s,]+$/g, '') || null;
