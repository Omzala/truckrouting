/** The API's answers, exactly as Django sends them. See backend/planner/api/presenters.py. */

import type { RiskLevel } from '../lib/risk';

export interface Place {
  label: string;
  detail: string;
  lat: number;
  lon: number;
  timezone: string;
}

export interface Weather {
  wind_mph: number;
  gust_mph: number | null;
  rain_in_per_hr: number;
  snow_in_per_hr: number;
  temperature_f: number;
}

export interface Risk {
  level: RiskLevel;
  wind: RiskLevel;
  rain: RiskLevel;
  snow: RiskLevel;
  load_rule_applied: boolean;
}

export interface Checkpoint {
  /** Index into the route's decoded geometry. */
  vertex: number;
  mile: number;
  near: string | null;
  eta: string;
  timezone: string;
  elapsed_seconds: number;
  weather: Weather;
  risk: Risk;
}

/** A run of road with one risk level. */
export interface Stretch {
  level: RiskLevel;
  from_vertex: number;
  to_vertex: number;
  from_mile: number;
  to_mile: number;
}

export interface Rest {
  kind: 'break' | 'off_duty';
  vertex: number;
  mile: number;
  starts_after_seconds: number;
  seconds: number;
  near: string | null;
}

export interface Score {
  no_travel_miles: number;
  severe_miles: number;
  high_miles: number;
  average_risk: number;
  travel_minutes: number;
}

export interface Route {
  id: string;
  highways: string[];
  miles: number;
  drive_seconds: number;
  rest_seconds: number;
  travel_seconds: number;
  arrival: string;
  score: Score;
  worst: RiskLevel;
  miles_by_level: Record<RiskLevel, number>;
  /** Encoded polyline with five decimal places. */
  geometry: string;
  stretches: Stretch[];
  checkpoints: Checkpoint[];
  rests: Rest[];
}

export interface DepartureOption {
  departure: string;
  route_id: string;
  worst: RiskLevel;
  score: Score;
}

/** Readings at which Moderate, High, Severe and No Travel begin. */
export type RiskStarts = [number, number, number, number];

export type Condition = 'wind_mph' | 'rain_in_per_hr' | 'snow_in_per_hr';

export interface TripPlan {
  departure: string;
  origin_timezone: string;
  destination_timezone: string;
  load_lb: number;
  interval_miles: number;
  sources: {
    routing: string;
    /** False if the routes came from a service that only knows cars. */
    routes_are_for_trucks: boolean;
    weather: string;
    weather_is_simulated: boolean;
  };
  risk_starts: Record<Condition, RiskStarts>;
  recommendation: {
    route_id: string;
    is_safe: boolean;
    comparisons: { route_id: string; decided_by: keyof Score | null }[];
  };
  routes: Route[];
  departure_outlook: DepartureOption[];
  safer_departure: DepartureOption | null;
  corridor_token: string;
}

/** A route before its weather is known. */
export type RoutePreview = Pick<Route, 'id' | 'highways' | 'miles' | 'geometry'>;

export interface Corridor {
  start: string;
  source: string;
  grid: {
    x: number;
    y: number;
    step: number;
    columns: number;
    rows: number;
    cells: number[];
    half_width_miles: number;
  };
  /** `values[cell][hour]` is the reading multiplied by `scale`. */
  conditions: Record<Condition, { scale: number; values: number[][] }>;
}

export interface RiskRules {
  thresholds: Record<Condition, { level: RiskLevel; starts_at: number; inclusive: boolean }[]>;
  load_rules: { above_lb: number; wind_level: RiskLevel; becomes: RiskLevel }[];
}
