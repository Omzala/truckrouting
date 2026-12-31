import { expect, test } from 'vitest';

import {
  describeWeather,
  formatDayClock,
  formatDayHour,
  formatDuration,
  formatZone,
} from './format';

test.each([
  [35 * 60, '35 min'],
  [10 * 3600, '10 h'],
  [14 * 3600 + 5 * 60, '14 h 5 m'],
  [3599, '1 h'], // rounds up to the hour instead of reading "60 m"
])('%d seconds is %s', (seconds, text) => {
  expect(formatDuration(seconds)).toBe(text);
});

test('times are shown on the clock of the place they belong to', () => {
  const moment = '2026-12-30T14:40:00Z';
  expect(formatDayClock(moment, 'America/Chicago')).toBe('Wed 8:40 AM');
  expect(formatDayClock(moment, 'America/Denver')).toBe('Wed 7:40 AM');
  expect(formatZone(moment, 'America/Denver')).toBe('MST');
  expect(formatZone('2026-07-01T12:00:00Z', 'America/Denver')).toBe('MDT');
});

test('only mentions rain and snow when there is any', () => {
  const dry = {
    wind_mph: 12.34,
    gust_mph: null,
    rain_in_per_hr: 0,
    snow_in_per_hr: 0,
    temperature_f: 30,
    wind_from: null,
    visibility_miles: null,
  };
  expect(describeWeather(dry)).toEqual([{ kind: 'wind', text: '12.3 mph' }]);
  expect(describeWeather({ ...dry, snow_in_per_hr: 1.5 }).at(-1)).toEqual({
    kind: 'snow',
    text: '1.50 in/hr',
  });
});

test('an hourly forecast has no minutes', () => {
  expect(formatDayHour('2026-12-31T21:00:00Z', 'America/Los_Angeles')).toBe('Thu 1 PM');
  expect(formatDayHour('2027-01-01T06:00:00Z', 'America/Chicago')).toBe('Fri 12 AM');
});
