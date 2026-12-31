import { useId, useState } from 'react';

import type { DepartureOption, TripPlan } from '../api/types';
import { arrivalOf, describeSlack, latestOnTime, type Deadline } from '../lib/deadline';
import { formatClock, formatDayClock, formatNumber } from '../lib/format';
import { RISK_LABELS, type RiskLevel } from '../lib/risk';
import styles from './DepartureOutlook.module.css';

interface Props {
  plan: TripPlan;
  deadline: Deadline | null;
  /** Plans the trip again for another departure. */
  onLeaveAt: (departure: string) => void;
  isPlanning: boolean;
}

/** The best route's dangerous miles for every departure in the next 24 hours. */
export function DepartureOutlook({ plan, deadline, onLeaveAt, isPlanning }: Props) {
  const id = useId();
  const options = plan.departure_outlook;
  const safer = options.findIndex(({ departure }) => departure === plan.safer_departure?.departure);
  const [choice, setChoice] = useState(Math.max(0, safer));
  const chosen = options[choice];
  if (!chosen) return null;

  const zone = plan.origin_timezone;
  const mostMiles = Math.max(1, ...options.map(hazardMiles));
  const isLate = (option: DepartureOption) =>
    deadline !== null && deadline.slack(arrivalOf(option)) < 0;
  return (
    <section className={styles.outlook}>
      <h2 id={id}>Leaving later</h2>
      <p>
        {summarize(plan)} {deadline && describeLatest(options, deadline, zone)}
      </p>
      <div className={styles.chart}>
        {options.map((option, i) => (
          <span
            key={option.departure}
            className={styles.column}
            data-chosen={i === choice}
            data-late={isLate(option) || undefined}
          >
            {HAZARDS.map(({ level, field }) => (
              <i
                key={level}
                data-level={level}
                style={{ height: `${(option.score[field] / mostMiles) * 100}%` }}
              />
            ))}
            {hazardMiles(option) === 0 && <i data-level="low" />}
          </span>
        ))}
        <input
          type="range"
          min={0}
          max={options.length - 1}
          value={choice}
          aria-labelledby={id}
          aria-valuetext={describe(chosen, zone)}
          onChange={(event) => {
            setChoice(event.target.valueAsNumber);
          }}
        />
      </div>
      <div className={styles.hours} aria-hidden="true">
        {options
          .filter((_, i) => i % 6 === 0)
          .map(({ departure }) => (
            <span key={departure}>{formatClock(departure, zone).replace(':00', '')}</span>
          ))}
      </div>
      <div className={styles.choice}>
        <span>
          {describe(chosen, zone)}
          {deadline && `, ${describeSlack(deadline.slack(arrivalOf(chosen)))}`}
        </span>
        {choice > 0 && (
          <button
            type="button"
            disabled={isPlanning}
            onClick={() => {
              onLeaveAt(chosen.departure);
            }}
          >
            Leave then
          </button>
        )}
      </div>
    </section>
  );
}

const HAZARDS = [
  { level: 'high', field: 'high_miles' },
  { level: 'severe', field: 'severe_miles' },
  { level: 'no_travel', field: 'no_travel_miles' },
] as const satisfies { level: RiskLevel; field: string }[];

const hazardMiles = ({ score }: DepartureOption) =>
  HAZARDS.reduce((total, { field }) => total + score[field], 0);

function summarize({ departure_outlook: [planned], safer_departure: safer, ...plan }: TripPlan) {
  if (!planned || hazardMiles(planned) === 0) {
    return 'Nothing above Moderate if you leave as planned. No reason to wait.';
  }
  if (!safer) return 'No departure in the next 24 hours is safer than the one you planned.';
  const time = formatDayClock(safer.departure, plan.origin_timezone);
  return hazardMiles(safer) === 0
    ? `Leave at ${time} and route ${safer.route_id} has nothing above Moderate.`
    : `The safest departure in the next 24 hours is ${time}, on route ${safer.route_id}.`;
}

function describeLatest(options: DepartureOption[], deadline: Deadline, zone: string): string {
  const latest = latestOnTime(options, deadline);
  if (!latest) return 'At no hour does the safest route make your appointment.';
  // The last hour on the chart is not the last chance, only the end of the chart.
  if (latest === options.at(-1)) return 'The safest route makes your appointment at any of them.';
  return `To make your appointment on the safest route, leave by ${formatDayClock(latest.departure, zone)}.`;
}

function describe(option: DepartureOption, zone: string): string {
  const time = formatDayClock(option.departure, zone);
  const parts = HAZARDS.filter(({ field }) => option.score[field] > 0)
    .reverse()
    .map(({ level, field }) => `${formatNumber(option.score[field])} mi ${RISK_LABELS[level]}`);
  return `${time}: route ${option.route_id}, ${parts.join(', ') || `${RISK_LABELS[option.worst]} at worst`}`;
}
