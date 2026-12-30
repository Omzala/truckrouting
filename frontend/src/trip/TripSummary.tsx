import { PencilLine } from 'lucide-react';

import { formatDayClock, formatNumber } from '../lib/format';
import type { TripPlan } from '../api/types';
import type { TripRequest } from './tripRequest';
import styles from './TripSummary.module.css';

interface Props {
  trip: TripRequest;
  plan: TripPlan;
  onEdit: () => void;
}

/** The trip in two lines, once the form has done its job. */
export function TripSummary({ trip, plan, onEdit }: Props) {
  return (
    <div className={styles.summary}>
      <div>
        <h2>
          {trip.origin.label} to {trip.destination.label}
        </h2>
        <p>
          {formatDayClock(plan.departure, plan.origin_timezone)}, {formatNumber(plan.load_lb)} lb,
          every {plan.interval_miles} mi
        </p>
      </div>
      <button type="button" onClick={onEdit}>
        <PencilLine size={16} aria-hidden="true" />
        Edit
      </button>
    </div>
  );
}
