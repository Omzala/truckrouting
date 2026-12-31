/**
 * Turns a route into what its driver needs to know, in the order it happens.
 *
 * Forty checkpoints are a table. "Severe wind from Stuart to Lincoln, worst near Omaha at 8:47 PM" is
 * something to act on. Every number comes from the plan, and nothing here judges the weather again.
 */

import type { Advisory, Checkpoint, Hazard, OfficialWarning, Rest } from '../api/types';
import { formatClock, formatDayClock, formatNumber, formatZone } from '../lib/format';
import { truckAt, type Journey } from '../lib/journey';
import { nameRest } from '../lib/rest';
import { RISK_LABELS, RISK_LEVELS, type RiskLevel } from '../lib/risk';
import { nameHazard } from './hazards';

export type EventKind =
  'leave' | 'weather' | 'hazard' | 'warning' | 'rest' | 'dusk' | 'dawn' | 'clocks' | 'arrive';

export interface RoadEvent {
  id: string;
  kind: EventKind;
  /** When it begins, in seconds after departure, and where. */
  seconds: number;
  mile: number;
  /** The checkpoint that shows it on the map. */
  checkpoint: number;
  time: string;
  title: string;
  detail: string;
  level?: RiskLevel;
  hazard?: Hazard;
  rest?: Rest;
  warning?: OfficialWarning;
}

/** What comes first when several things begin at the same checkpoint. */
const ORDER: EventKind[] = [
  'leave',
  'clocks',
  'dawn',
  'dusk',
  'warning',
  'weather',
  'hazard',
  'rest',
  'arrive',
];

interface Span {
  first: number;
  last: number;
  /** Whether there is a checkpoint in it where the road is fine. */
  isBroken: boolean;
}

export function buildBriefing(journey: Journey, warnings: OfficialWarning[] = []): RoadEvent[] {
  const { route } = journey;
  const points = route.checkpoints;
  const start = points[0];
  const end = points.at(-1);
  if (!start || !end) return [];

  const events: RoadEvent[] = [
    { ...at(points, 0, 'leave'), title: `Leave ${nameOf(start)}`, detail: describeNow(start) },
    ...spansOf(points, ({ risk }) => risk.level !== 'low').map((span) =>
      describeWeather(points, span),
    ),
    ...hazardsOf(points),
    ...warnings.map((warning) => describeWarning(points, warning)),
    ...route.rests.map((rest) => describeRest(points, rest)),
    ...route.nights.flatMap((night) => describeNight(journey, night)),
    ...clockChanges(points),
    {
      ...at(points, points.length - 1, 'arrive'),
      title: `Arrive in ${nameOf(end)}`,
      detail: describeNow(end),
    },
  ];
  return events.sort(
    (a, b) => a.seconds - b.seconds || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind),
  );
}

/** The names of the official warnings in force on the way, the gravest first. */
export function namesInForce(events: RoadEvent[]): string[] {
  const met = events.flatMap(({ warning }) => (warning?.is_met ? warning : []));
  const byGravity = met.sort(
    (a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity),
  );
  return [...new Set(byGravity.map(({ event }) => event))];
}

const SEVERITIES: OfficialWarning['severity'][] = [
  'extreme',
  'severe',
  'moderate',
  'minor',
  'unknown',
];

/** How many things on the way call for care. */
export const countTrouble = (events: RoadEvent[]) =>
  events.filter(
    ({ kind, warning }) =>
      kind === 'weather' || kind === 'hazard' || (kind === 'warning' && warning?.is_met),
  ).length;

function at(points: Checkpoint[], index: number, kind: EventKind) {
  const point = points[index];
  const seconds = point?.elapsed_seconds ?? 0;
  return {
    id: `${kind}-${index}`,
    kind,
    seconds,
    mile: point?.mile ?? 0,
    checkpoint: index,
    time: point ? formatDayClock(point.eta, point.timezone) : '',
  };
}

/**
 * Runs of checkpoints for which `is` holds. One in between that differs does not end a run: "on and
 * off for 75 miles" is easier to remember than two warnings.
 */
function spansOf(points: Checkpoint[], is: (point: Checkpoint) => boolean): Span[] {
  const spans: Span[] = [];
  points.forEach((point, i) => {
    if (!is(point)) return;
    const open = spans.at(-1);
    if (!open || i - open.last > 2) spans.push({ first: i, last: i, isBroken: false });
    else {
      open.isBroken ||= i - open.last === 2;
      open.last = i;
    }
  });
  return spans;
}

function describeWeather(points: Checkpoint[], span: Span): RoadEvent {
  const inside = points.slice(span.first, span.last + 1);
  const worst = inside.reduce((a, b) => (severity(b) > severity(a) ? b : a));
  const { weather, risk } = worst;
  const causes = (['wind', 'rain', 'snow'] as const).filter((kind) => risk[kind] === risk.level);
  const readings = [
    `${weather.wind_mph.toFixed(0)} mph wind`,
    weather.gust_mph !== null && `gusts to ${weather.gust_mph.toFixed(0)}`,
    weather.rain_in_per_hr > 0 && `${weather.rain_in_per_hr.toFixed(2)} in/hr of rain`,
    weather.snow_in_per_hr > 0 && `${weather.snow_in_per_hr.toFixed(1)} in/hr of snow`,
  ].filter(Boolean);
  return {
    ...at(points, span.first, 'weather'),
    level: risk.level,
    title: `${RISK_LABELS[risk.level]}${risk.level === 'no_travel' ? '' : ' risk'} from ${causes.join(' and ')}`,
    detail: `${whereabouts(points, span)}. ${
      inside.length > 1 ? `Worst near ${nameOf(worst)} at ${clockAt(worst)}: ` : ''
    }${readings.join(', ')}.`,
  };
}

/** By level first, and then by how strong the wind is. */
const severity = ({ risk, weather }: Checkpoint) =>
  RISK_LEVELS.indexOf(risk.level) * 1000 + weather.wind_mph;

function hazardsOf(points: Checkpoint[]): RoadEvent[] {
  const kinds: [Hazard, Advisory['side']][] = [
    ['crosswind', 'left'],
    ['crosswind', 'right'],
    ['ice', null],
    ['low_visibility', null],
    ['thunder', null],
    ['glare', null],
    ['gelling', null],
  ];
  return kinds.flatMap(([hazard, side]) => {
    const matching = ({ advisories }: Checkpoint) =>
      advisories.find((advisory) => advisory.hazard === hazard && advisory.side === side);
    return spansOf(points, (point) => matching(point) !== undefined).map((span) => {
      const readings = points
        .slice(span.first, span.last + 1)
        .flatMap((point) => matching(point)?.reading ?? []);
      const event = at(points, span.first, 'hazard');
      return {
        ...event,
        id: `${hazard}-${side ?? ''}-${span.first}`,
        hazard,
        title: nameHazard({ hazard, side }),
        detail: `${whereabouts(points, span)}${describeHazard(hazard, readings)}`,
      };
    });
  });
}

/** What follows after the place: how bad it gets there, and what to do about it. */
function describeHazard(hazard: Hazard, readings: number[]): string {
  const most = Math.max(...readings).toFixed(0);
  const least = Math.min(...readings);
  switch (hazard) {
    case 'crosswind':
      return `. Gusts of ${most} mph push against the side of the trailer.`;
    case 'ice':
      return `. Rain at ${least.toFixed(0)}°F can freeze on the road.`;
    case 'low_visibility':
      return `. You may see only ${describeDistance(least)} ahead.`;
    case 'thunder':
      return '. Expect sudden gusts and standing water.';
    case 'glare':
      return '. The sun is straight ahead, too low for the visor.';
    case 'gelling':
      return `, down to ${least.toFixed(0)}°F. Fill up with winter diesel, or treat it, before then.`;
  }
}

/** "a quarter mile", because nobody thinks in hundredths of one. */
function describeDistance(miles: number): string {
  if (miles < 0.18)
    return `${formatNumber(Math.max(100, Math.round((miles * 5280) / 100) * 100))} feet`;
  if (miles < 0.38) return 'a quarter mile';
  return 'half a mile';
}

function describeWarning(points: Checkpoint[], warning: OfficialWarning): RoadEvent {
  const index = indexNear(points, warning.from_mile);
  const { is_met, starts, ends, timezone, passes_at } = warning;
  const isTooLate = Date.parse(starts) > Date.parse(passes_at);
  const when = is_met
    ? `In force when you pass, until ${formatDayClock(ends, timezone)}`
    : isTooLate
      ? `Starts ${formatDayClock(starts, timezone)}, after you have passed`
      : `Ends ${formatDayClock(ends, timezone)}, before you get there`;
  const miles = warning.to_mile - warning.from_mile;
  const where = `Near ${warning.near ?? `mile ${formatNumber(warning.from_mile)}`}`;
  return {
    ...at(points, index, 'warning'),
    id: `warning-${warning.event}-${warning.from_mile}`,
    warning,
    title: warning.event,
    detail: `${where}${miles > 0 ? `, for ${formatNumber(miles)} miles` : ''}. ${when}. ${warning.office}.`,
  };
}

function describeRest(points: Checkpoint[], rest: Rest): RoadEvent {
  const index = indexNear(points, rest.mile);
  const point = points[index];
  const zone = point?.timezone ?? 'UTC';
  const departure = Date.parse(points[0]?.eta ?? '');
  const begins = new Date(departure + rest.starts_after_seconds * 1000);
  const ends = new Date(begins.getTime() + rest.seconds * 1000);
  const place = rest.is_planned ? rest.parking[0]?.name : undefined;
  return {
    ...at(points, index, 'rest'),
    id: `rest-${rest.starts_after_seconds}`,
    seconds: rest.starts_after_seconds,
    mile: rest.mile,
    time: formatDayClock(begins, zone),
    rest,
    title: nameRest(rest),
    detail: [
      `${place ? `At ${place}, ${rest.near ?? ''}` : `Around ${rest.near ?? 'here'}`}, until ${formatDayClock(ends, zone)}.`,
      rest.is_planned && 'Your own stop, to let the weather pass.',
      rest.parking.length === 0 &&
        'There is no truck stop on our list shortly before it, so look for one early.',
    ]
      .filter(Boolean)
      .join(' '),
  };
}

function describeNight(journey: Journey, night: { from_seconds: number; to_seconds: number }) {
  const { route } = journey;
  const change = (kind: 'dusk' | 'dawn', seconds: number): RoadEvent[] => {
    if (seconds <= 0 || seconds >= route.travel_seconds) return [];
    const { mile } = truckAt(journey, seconds);
    const index = indexNear(route.checkpoints, mile);
    const point = route.checkpoints[index];
    const moment = new Date(Date.parse(route.checkpoints[0]?.eta ?? '') + seconds * 1000);
    return [
      {
        ...at(route.checkpoints, index, kind),
        id: `${kind}-${seconds}`,
        seconds,
        mile,
        time: formatDayClock(moment, point?.timezone ?? 'UTC'),
        title: kind === 'dusk' ? 'Dark from here' : 'Light again',
        detail: point ? `Around ${nameOf(point)}` : '',
      },
    ];
  };
  return [...change('dusk', night.from_seconds), ...change('dawn', night.to_seconds)];
}

/** Where the clocks along the road jump by an hour, which makes an appointment easy to miss. */
function clockChanges(points: Checkpoint[]): RoadEvent[] {
  return points.flatMap((point, i) => {
    const previous = points[i - 1];
    if (!previous) return [];
    const [before, after] = [previous, point].map(({ timezone }) =>
      offsetHours(point.eta, timezone),
    );
    if (before === undefined || after === undefined || before === after) return [];
    const hours = Math.abs(after - before);
    return [
      {
        ...at(points, i, 'clocks'),
        title: `Clocks go ${after < before ? 'back' : 'forward'} ${hours} h`,
        detail: `${formatZone(point.eta, point.timezone)} from around ${nameOf(point)}`,
      },
    ];
  });
}

function offsetHours(moment: string, timeZone: string): number {
  const local = new Date(moment).toLocaleString('sv-SE', { timeZone });
  return (Date.parse(`${local.replace(' ', 'T')}Z`) - Date.parse(moment)) / 3_600_000;
}

/** "From Stuart, IA to Lincoln, NE, 150 miles" */
function whereabouts(points: Checkpoint[], { first, last, isBroken }: Span): string {
  const [from, to] = [points[first], points[last]];
  if (!from || !to) return '';
  // Each checkpoint speaks for the road halfway to its neighbours.
  const starts = first === 0 ? 0 : (from.mile + (points[first - 1]?.mile ?? 0)) / 2;
  const ends = last === points.length - 1 ? to.mile : (to.mile + (points[last + 1]?.mile ?? 0)) / 2;
  const miles = `${isBroken ? 'on and off for ' : ''}${formatNumber(ends - starts)} miles`;
  return nameOf(from) === nameOf(to)
    ? `Near ${nameOf(from)}, ${miles}`
    : `From ${nameOf(from)} to ${nameOf(to)}, ${miles}`;
}

const nameOf = ({ near, mile }: Checkpoint) => near ?? `mile ${formatNumber(mile)}`;
const clockAt = ({ eta, timezone }: Checkpoint) => formatClock(eta, timezone);

function indexNear(points: Checkpoint[], mile: number): number {
  let nearest = 0;
  points.forEach((point, i) => {
    const best = points[nearest]?.mile ?? 0;
    if (Math.abs(point.mile - mile) < Math.abs(best - mile)) nearest = i;
  });
  return nearest;
}

function describeNow({ weather, is_dark }: Checkpoint): string {
  const falling = weather.snow_in_per_hr > 0 ? 'snow' : weather.rain_in_per_hr > 0 ? 'rain' : 'dry';
  return `${weather.temperature_f.toFixed(0)}°F and ${falling}, ${weather.wind_mph.toFixed(0)} mph wind${is_dark ? ', in the dark' : ''}.`;
}
