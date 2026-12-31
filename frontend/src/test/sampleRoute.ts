import type { Checkpoint, Route } from '../api/types';
import type { RiskLevel } from '../lib/risk';

/**
 * A 200-mile road due east along the equator, driven at 50 mph: Low, then Severe from mile 75 to
 * 125, then Low. There is a one-hour rest at mile 100.
 */
export function sampleRoute(change: Partial<Route> = {}): Route {
  return {
    id: 'A',
    highways: ['I-80'],
    miles: 200,
    drive_seconds: 4 * 3600,
    rest_seconds: 3600,
    travel_seconds: 5 * 3600,
    arrival: '2026-12-30T17:00:00Z',
    score: {
      no_travel_miles: 0,
      severe_miles: 50,
      high_miles: 0,
      average_risk: 0.75,
      travel_minutes: 300,
    },
    worst: 'severe',
    miles_by_level: { low: 150, moderate: 0, high: 0, severe: 50, no_travel: 0 },
    // Longitude 0, 1, 2, 3, 4 on the equator.
    geometry: '???_ibE?_ibE?_ibE?_ibE',
    stretches: [
      { level: 'low', from_vertex: 0, to_vertex: 1, from_mile: 0, to_mile: 75 },
      { level: 'severe', from_vertex: 1, to_vertex: 3, from_mile: 75, to_mile: 125 },
      { level: 'low', from_vertex: 3, to_vertex: 4, from_mile: 125, to_mile: 200 },
    ],
    checkpoints: [
      sampleCheckpoint(0, 0, 0, 'low'),
      sampleCheckpoint(1, 50, 1, 'low'),
      sampleCheckpoint(2, 100, 2, 'severe'),
      sampleCheckpoint(3, 150, 4, 'low'),
      sampleCheckpoint(4, 200, 5, 'low'),
    ],
    rests: [
      {
        kind: 'break',
        vertex: 2,
        mile: 100,
        starts_after_seconds: 2 * 3600,
        seconds: 3600,
        near: null,
        is_planned: false,
        parking: [],
      },
    ],
    nights: [],
    warnings_token: null,
    ...change,
  };
}

function sampleCheckpoint(
  vertex: number,
  mile: number,
  hours: number,
  level: RiskLevel,
): Checkpoint {
  return {
    vertex,
    mile,
    near: `Town ${vertex}, NE`,
    eta: new Date(Date.UTC(2026, 11, 30, 12 + hours)).toISOString(),
    timezone: 'America/Chicago',
    elapsed_seconds: hours * 3600,
    weather: {
      wind_mph: 10,
      gust_mph: null,
      rain_in_per_hr: 0,
      snow_in_per_hr: 0,
      temperature_f: 30,
      wind_from: null,
      visibility_miles: null,
    },
    risk: { level, wind: level, rain: 'low', snow: 'low', load_rule_applied: false },
    heading: 90,
    elevation_ft: null,
    is_dark: false,
    advisories: [],
  };
}
