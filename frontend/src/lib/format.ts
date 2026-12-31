/** Turns numbers and moments into the words a driver reads. */

import type { Weather } from '../api/types';

const wholeNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export const formatNumber = (value: number) => wholeNumber.format(value);

export const formatMiles = (miles: number) => `${formatNumber(miles)} mi`;

/** "14 h 5 m", "10 h" or "35 min", because "35 m" next to miles could mean metres. */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds / 60);
  const [hours, minutes] = [Math.floor(total / 60), total % 60];
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} m`;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatIn(timeZone: string, options: Intl.DateTimeFormatOptions, moment: string | Date) {
  const key = timeZone + JSON.stringify(options);
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone, ...options });
    formatters.set(key, formatter);
  }
  return formatter.format(new Date(moment));
}

/** "5:40 PM" */
export const formatClock = (moment: string | Date, timeZone: string) =>
  formatIn(timeZone, { hour: 'numeric', minute: '2-digit' }, moment);

/** "Thu 5:40 PM" */
export const formatDayClock = (moment: string | Date, timeZone: string) =>
  `${formatIn(timeZone, { weekday: 'short' }, moment)} ${formatClock(moment, timeZone)}`;

/** "Thu 5 PM", for forecasts that come by the hour */
export const formatDayHour = (moment: string | Date, timeZone: string) =>
  formatIn(timeZone, { weekday: 'short', hour: 'numeric' }, moment).replace(',', '');

/** "MST" */
export function formatZone(moment: string | Date, timeZone: string): string {
  const text = formatIn(timeZone, { hour: 'numeric', timeZoneName: 'short' }, moment);
  return text.split(' ').at(-1) ?? '';
}

export interface Reading {
  kind: 'wind' | 'rain' | 'snow';
  text: string;
}

/** The conditions worth mentioning. Wind is always one of them, rain and snow only if any falls. */
export function describeWeather(weather: Weather): Reading[] {
  const readings: Reading[] = [{ kind: 'wind', text: `${weather.wind_mph.toFixed(1)} mph` }];
  if (weather.rain_in_per_hr > 0) {
    readings.push({ kind: 'rain', text: `${weather.rain_in_per_hr.toFixed(2)} in/hr` });
  }
  if (weather.snow_in_per_hr > 0) {
    readings.push({ kind: 'snow', text: `${weather.snow_in_per_hr.toFixed(2)} in/hr` });
  }
  return readings;
}
