import { PencilLine } from 'lucide-react';

import type { Route, TripPlan } from '../api/types';
import { describeSlack, type Deadline } from '../lib/deadline';
import { formatDayClock, formatNumber, formatZone } from '../lib/format';
import { HEIGHTS, type TripRequest } from './tripRequest';
import styles from './TripSummary.module.css';

interface Props {
  trip: TripRequest;
  plan: TripPlan;
  /** The route that the arrival is for. */
  route: Route | undefined;
  deadline: Deadline | null;
  onEdit: () => void;
}

/** The trip as a line from start to end, once the form has done its job. */
export function TripSummary({ trip, plan, route, deadline, onEdit }: Props) {
  const slack = route && deadline ? deadline.slack(route.arrival) : null;
  const height = HEIGHTS.find(({ feet }) => feet === plan.height_ft)?.label;
  return (
    <div className={styles.summary}>
      <h2 className="visually-hidden">
        {trip.origin.label} to {trip.destination.label}
      </h2>
      <ol className={styles.line}>
        <li>
          <strong>{trip.origin.label}</strong>
          <span>
            {formatDayClock(plan.departure, plan.origin_timezone)}{' '}
            {formatZone(plan.departure, plan.origin_timezone)}
          </span>
        </li>
        <li>
          <strong>{trip.destination.label}</strong>
          {route && (
            <span>
              {formatDayClock(route.arrival, plan.destination_timezone)}{' '}
              {formatZone(route.arrival, plan.destination_timezone)}
            </span>
          )}
        </li>
      </ol>
      <div className={styles.facts}>
        <p>
          {[
            `${formatNumber(plan.load_lb)} lb`,
            height,
            plan.hazmat && 'hazmat',
            plan.driven_hours > 0 && `${plan.driven_hours} h driven`,
            `every ${plan.interval_miles} mi`,
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
        {slack !== null && (
          <p className={styles.slack} data-late={slack < 0}>
            {describeSlack(slack)}
          </p>
        )}
        <button type="button" onClick={onEdit}>
          <PencilLine size={15} aria-hidden="true" />
          Edit
        </button>
      </div>
    </div>
  );
}
