import { ArrowRight, BedDouble, Hourglass, Undo2 } from 'lucide-react';

import type { RouteWarnings } from '../api/queries';
import type { Route, TripPlan } from '../api/types';
import { describeSlack, type Deadline } from '../lib/deadline';
import { formatDayClock, formatDuration, formatNumber } from '../lib/format';
import { RISK_LABELS } from '../lib/risk';
import { dangerousMiles } from '../trip/savedTrips';
import type { TripStop } from '../trip/tripRequest';
import { InForce } from './InForce';
import styles from './StopoverCard.module.css';

interface Props {
  plan: TripPlan;
  /** The stop that is part of the plan already, if any. */
  stop: TripStop | null;
  /** Of every route, by its id. */
  warnings: Record<string, RouteWarnings | undefined>;
  deadline: Deadline | null;
  isPlanning: boolean;
  onChange: (stop: TripStop | null) => void;
}

/**
 * A stop that lets bad weather pass. On a blue sign, like every service sign along a highway that
 * tells a driver where to rest.
 */
export function StopoverCard(props: Props) {
  const { plan, stop, warnings, deadline, isPlanning, onChange } = props;
  if (stop) return <Taken {...props} stop={stop} />;
  const { stopover } = plan;
  if (!stopover) return null;

  const { route_id, place, begins, timezone, hours, is_night, worst, score, arrival } = stopover;
  const without = plan.routes.find(({ id }) => id === route_id);
  const best = plan.routes.find(({ id }) => id === plan.recommendation.route_id);
  const Icon = is_night ? BedDouble : Hourglass;
  return (
    <section className={styles.sign}>
      <header>
        <Icon size={30} aria-hidden="true" />
        <h2>{is_night ? 'Sleep through the storm' : `Let it pass for ${countHours(hours)}`}</h2>
      </header>
      <p>
        {is_night
          ? `Take the ten hours off that you need anyway at ${place.name}`
          : `Wait at ${place.name}`}
        {place.near && ` in ${place.near}`}, from {formatDayClock(begins, timezone)}. When you drive
        on, route {route_id} has nothing above {RISK_LABELS[worst]}, and you get there{' '}
        {formatDayClock(arrival, plan.destination_timezone)}
        {deadline && `, ${describeSlack(deadline.slack(arrival))}`}.
      </p>
      <InForce warnings={warnings[route_id]} route={route_id} />
      <dl>
        <div>
          <dt>Dangerous miles on route {route_id}</dt>
          <dd>
            {without && (
              <>
                <s>{formatNumber(dangerousMiles(without.score))}</s>
                <ArrowRight size={19} aria-label="now" />
              </>
            )}
            {formatNumber(dangerousMiles(score))}
          </dd>
        </div>
        {best && (
          <div>
            <dt>Than route {best.id} without it</dt>
            <dd>{compareTimes(stopover.travel_seconds, best)}</dd>
          </div>
        )}
      </dl>
      <button
        type="button"
        disabled={isPlanning}
        onClick={() => {
          onChange({ routeId: route_id, mile: place.mile, hours });
        }}
      >
        Plan it this way
      </button>
    </section>
  );
}

function Taken({ plan, stop, isPlanning, onChange }: Props & { stop: TripStop }) {
  const route = plan.routes.find(({ id }) => id === stop.routeId);
  const best = plan.routes.find(({ id }) => id === plan.recommendation.route_id);
  const rest = route?.rests.find(({ is_planned }) => is_planned);
  const place = rest?.parking[0]?.name ?? rest?.near;
  return (
    <section className={`${styles.sign} ${styles.taken}`}>
      <p>
        <strong>
          {countHours(stop.hours)} at {place ?? `mile ${formatNumber(stop.mile)}`}
        </strong>{' '}
        {route && describeResult(route, best)}
      </p>
      <button
        type="button"
        disabled={isPlanning}
        onClick={() => {
          onChange(null);
        }}
      >
        <Undo2 size={16} aria-hidden="true" />
        Remove stop
      </button>
    </section>
  );
}

/** What the stop does for its route, next to the route that would be best without it. */
function describeResult(route: Route, best: Route | undefined): string {
  const calm = `Route ${route.id} then has nothing above ${RISK_LABELS[route.worst]}`;
  return best && best.id !== route.id
    ? `${calm}. ${compareTimes(route.travel_seconds, best)} than route ${best.id}.`
    : `${calm}.`;
}

const countHours = (hours: number) => `${hours} ${hours === 1 ? 'hour' : 'hours'}`;

function compareTimes(seconds: number, best: Route): string {
  const later = seconds - best.travel_seconds;
  if (Math.abs(later) < 60) return 'No later';
  return `${formatDuration(Math.abs(later))} ${later < 0 ? 'sooner' : 'later'}`;
}
