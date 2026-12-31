import { Siren } from 'lucide-react';
import type { ReactNode } from 'react';

import type { RouteWarnings } from '../api/queries';
import type { Route, TripPlan } from '../api/types';
import { describeSlack, type Deadline } from '../lib/deadline';
import { formatDayClock, formatDuration, formatMiles, formatZone } from '../lib/format';
import type { Journey } from '../lib/journey';
import { RISK_LABELS } from '../lib/risk';
import { namesInForce } from '../road/briefing';
import type { TripRequest } from '../trip/tripRequest';
import { describeHazards, explainChoice, explainDeadline } from './explain';
import { HighwayShields } from './HighwayShields';
import { TimeRibbon } from './TimeRibbon';
import styles from './RouteList.module.css';

interface Props {
  trip: TripRequest;
  plan: TripPlan;
  journeys: Journey[];
  warnings: Record<string, RouteWarnings | undefined>;
  deadline: Deadline | null;
  selectedId: string;
  onSelect: (routeId: string) => void;
  /** Shown right under the recommendation, as another way to do it. */
  aside: ReactNode;
}

/** The recommended route on a guide sign, with the alternatives under it. */
export function RouteList({
  trip,
  plan,
  journeys,
  warnings,
  deadline,
  selectedId,
  onSelect,
  aside,
}: Props) {
  const { route_id, is_safe } = plan.recommendation;
  const best = journeys.find(({ route }) => route.id === route_id);
  const others = journeys.filter(({ route }) => route.id !== route_id);
  const times = plan.routes.map(({ travel_seconds }) => travel_seconds);
  if (!best) return null;

  const shared = { plan, deadline, fastest: Math.min(...times) };
  const span = Math.max(...times);
  const late = deadline && explainDeadline(plan, deadline);
  return (
    <section aria-label="Routes" className={styles.list}>
      <div className={styles.post} data-safe={is_safe}>
        <p className={styles.tab}>{is_safe ? 'Best route' : 'No safe route'}</p>
        <button
          type="button"
          className={styles.sign}
          aria-pressed={selectedId === best.route.id}
          onClick={() => {
            onSelect(best.route.id);
          }}
        >
          <span className={styles.signTop}>
            <span className={styles.letter}>{best.route.id}</span>
            <HighwayShields highways={best.route.highways} />
          </span>
          <span className={styles.destination}>
            <span>{trip.destination.label}</span>
            <span>{formatMiles(best.route.miles)}</span>
          </span>
          <RouteTimes route={best.route} {...shared} />
          <span className={styles.stripFrame}>
            <TimeRibbon journey={best} span={span} />
          </span>
          <span className={styles.why}>
            {is_safe
              ? explainChoice(plan)
              : `Every route crosses No travel weather. This one has the least: ${describeHazards(best.route) ?? ''}.`}
          </span>
          <InForce warnings={warnings[best.route.id]} />
          {late && <span className={styles.late}>{late}</span>}
        </button>
      </div>

      {aside}

      {others.map((journey) => {
        const { route } = journey;
        return (
          <button
            key={route.id}
            type="button"
            className={styles.route}
            aria-pressed={selectedId === route.id}
            onClick={() => {
              onSelect(route.id);
            }}
          >
            <span className={styles.routeTop}>
              <span className={styles.letter}>{route.id}</span>
              <HighwayShields highways={route.highways} />
              <span className={styles.miles}>{formatMiles(route.miles)}</span>
            </span>
            <TimeRibbon journey={journey} span={span} />
            <RouteTimes route={route} {...shared} />
            <span className={styles.hazards} data-level={route.worst}>
              {describeHazards(route) ?? `${RISK_LABELS[route.worst]} risk at worst`}
            </span>
            <InForce warnings={warnings[route.id]} />
          </button>
        );
      })}
    </section>
  );
}

function asSentence(parts: (string | false)[]): string {
  const text = parts.filter(Boolean).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Official warnings on a route. They stand on the card itself, because they can be right where the
 * forecast that ranks the routes sees nothing.
 */
function InForce({ warnings }: { warnings: RouteWarnings | undefined }) {
  const names = namesInForce(warnings?.data);
  if (names.length === 0) return null;
  const [first, second, ...others] = names;
  return (
    <span className={styles.inForce}>
      <Siren size={18} aria-hidden="true" />
      <span>
        {[first, second].filter(Boolean).join(', ')}
        {others.length > 0 && ` and ${others.length} more`}
      </span>
    </span>
  );
}

interface TimesProps {
  route: Route;
  plan: TripPlan;
  deadline: Deadline | null;
  fastest: number;
}

function RouteTimes({ route, plan, deadline, fastest }: TimesProps) {
  const zone = plan.destination_timezone;
  const extra = route.travel_seconds - fastest;
  const slack = deadline?.slack(route.arrival);
  return (
    <span className={styles.times}>
      <strong>{formatDuration(route.travel_seconds)}</strong>
      <span>
        Arrives {formatDayClock(route.arrival, zone)} {formatZone(route.arrival, zone)}
      </span>
      <small>
        {asSentence([
          slack !== undefined && describeSlack(slack),
          extra >= 60 ? `${formatDuration(extra)} longer than the fastest` : 'fastest',
          route.rest_seconds > 0 && `with ${formatDuration(route.rest_seconds)} of rest`,
        ])}
      </small>
    </span>
  );
}
