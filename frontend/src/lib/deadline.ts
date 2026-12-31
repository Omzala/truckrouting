/** Whether a load gets there in time. */

import type { DepartureOption } from '../api/types';
import { formatDuration } from './format';
import { fromLocalTime } from './localTime';

export interface Deadline {
  moment: Date;
  /** Seconds to spare for an arrival at this moment. Negative when it is late. */
  slack: (arrival: string | Date) => number;
}

export function readDeadline(deliverBy: string | null, timeZone: string): Deadline | null {
  if (!deliverBy) return null;
  const moment = fromLocalTime(deliverBy, timeZone);
  return {
    moment,
    slack: (arrival) => (moment.getTime() - new Date(arrival).getTime()) / 1000,
  };
}

/** "1 h 20 m early" or "35 min late" */
export function describeSlack(seconds: number): string {
  if (Math.abs(seconds) < 60) return 'Just in time';
  return `${formatDuration(Math.abs(seconds))} ${seconds > 0 ? 'early' : 'late'}`;
}

export const arrivalOf = ({ departure, score }: DepartureOption) =>
  new Date(Date.parse(departure) + score.travel_minutes * 60_000);

/** The last departure on the list that still gets there in time, or null if none does. */
export function latestOnTime(options: DepartureOption[], deadline: Deadline) {
  return options.findLast((option) => deadline.slack(arrivalOf(option)) >= 0) ?? null;
}
