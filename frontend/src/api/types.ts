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
  /** Compass direction the wind comes from. Null, like visibility, if the source does not say. */
  wind_from: number | null;
  visibility_miles: number | null;
}

export interface Risk {
  level: RiskLevel;
  wind: RiskLevel;
  rain: RiskLevel;
  snow: RiskLevel;
  load_rule_applied: boolean;
}

export type Hazard = 'crosswind' | 'ice' | 'low_visibility' | 'thunder' | 'glare' | 'gelling';

/** Something to watch out for that the risk level does not know about. */
export interface Advisory {
  hazard: Hazard;
  /** Miles per hour of crosswind, miles of visibility, or degrees Fahrenheit. */
  reading: number | null;
  /** Where a crosswind comes from. */
  side: 'left' | 'right' | null;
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
  /** Compass direction of the road. */
  heading: number;
  elevation_ft: number | null;
  is_dark: boolean;
  advisories: Advisory[];
}

/** A run of road with one risk level. */
export interface Stretch {
  level: RiskLevel;
  from_vertex: number;
  to_vertex: number;
  from_mile: number;
  to_mile: number;
}

/** A truck stop or rest area beside a route. */
export interface RoadsidePlace {
  name: string;
  kind: 'truck_stop' | 'rest_area';
  near: string | null;
  lat: number;
  lon: number;
  mile: number;
  miles_off_route: number;
}

export interface Rest {
  kind: 'break' | 'off_duty' | 'wait';
  /** Chosen by the driver, and not only required by the rules. */
  is_planned: boolean;
  vertex: number;
  mile: number;
  starts_after_seconds: number;
  seconds: number;
  near: string | null;
  /** Where to park for it, the last chance first. */
  parking: RoadsidePlace[];
}

export interface Night {
  from_seconds: number;
  to_seconds: number;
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
  /** When it is dark around the truck, up to 48 hours or arrival. */
  nights: Night[];
  /** Null for a simulated storm, which no official warning is about. */
  warnings_token: string | null;
}

/** A stop that lets bad weather pass. */
export interface Stopover {
  route_id: string;
  place: RoadsidePlace;
  begins: string;
  timezone: string;
  hours: number;
  /** Long enough to count as the driver's ten hours off duty. */
  is_night: boolean;
  worst: RiskLevel;
  score: Score;
  travel_seconds: number;
  arrival: string;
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
  height_ft: number;
  hazmat: boolean;
  driven_hours: number;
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
  stopover: Stopover | null;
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
  /** `[cell][hour]`: where the wind comes from, in tens of degrees. Null if nobody knows. */
  wind_from_tens: number[][] | null;
}

/** A warning of the National Weather Service on part of a route. */
export interface OfficialWarning {
  event: string;
  severity: 'extreme' | 'severe' | 'moderate' | 'minor' | 'unknown';
  starts: string;
  ends: string;
  office: string;
  /** Whether it is in force when the truck gets there. */
  is_met: boolean;
  from_mile: number;
  to_mile: number;
  near: string | null;
  timezone: string;
  passes_at: string;
  lat: number;
  lon: number;
}

export interface FreightCorridor {
  highway: string;
  area: string;
  origin: Place;
  destination: Place;
  miles: number;
  /** Encoded polyline with five decimal places. */
  geometry: string;
  /** The worst level anywhere along it, for each of the next 24 hours. */
  levels: RiskLevel[];
  worst: { near: string; time: string; timezone: string; weather: Weather; risk: Risk };
}

export interface FreightOutlook {
  start: string;
  load_lb: number;
  source: string;
  /** The roughest first. */
  corridors: FreightCorridor[];
}

export interface RiskRules {
  thresholds: Record<Condition, { level: RiskLevel; starts_at: number; inclusive: boolean }[]>;
  load_rules: { above_lb: number; wind_level: RiskLevel; becomes: RiskLevel }[];
}
