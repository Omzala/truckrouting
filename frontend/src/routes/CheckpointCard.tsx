import { TriangleAlert } from 'lucide-react';

import type { Checkpoint, TripPlan } from '../api/types';
import { formatDayClock, formatNumber, formatZone } from '../lib/format';
import { RISK_LABELS } from '../lib/risk';
import { nameHazard } from '../road/hazards';
import styles from './CheckpointCard.module.css';
import { RiskChip } from './RiskChip';
import { WindDial } from './WindDial';

/** Everything known about one checkpoint. Opens on the map. */
export function CheckpointCard({ checkpoint, plan }: { checkpoint: Checkpoint; plan: TripPlan }) {
  const { weather, risk, eta, timezone, advisories } = checkpoint;
  return (
    <div className={styles.card}>
      <header>
        <div>
          <strong>{checkpoint.near ?? `Mile ${formatNumber(checkpoint.mile)}`}</strong>
          <p>Mile {formatNumber(checkpoint.mile)}</p>
        </div>
        <RiskChip level={risk.level} />
      </header>
      <p className={styles.eta}>
        Arrives {formatDayClock(eta, timezone)} {formatZone(eta, timezone)}
      </p>
      <div className={styles.weather}>
        <WindDial checkpoint={checkpoint} />
        <table>
          <tbody>
            <Row
              name="Wind"
              value={`${weather.wind_mph.toFixed(1)} mph`}
              note={weather.gust_mph === null ? '' : `gusts ${weather.gust_mph.toFixed(0)}`}
              level={risk.wind}
            />
            <Row
              name="Rain"
              value={`${weather.rain_in_per_hr.toFixed(2)} in/hr`}
              level={risk.rain}
            />
            <Row
              name="Snow"
              value={`${weather.snow_in_per_hr.toFixed(2)} in/hr`}
              level={risk.snow}
            />
          </tbody>
        </table>
      </div>
      {risk.load_rule_applied && (
        <p className={styles.note}>
          Raised to {RISK_LABELS[risk.wind]} by the {formatNumber(plan.load_lb)} lb load.
        </p>
      )}
      <p className={styles.note}>{describeSurroundings(checkpoint)}</p>
      {advisories.length > 0 && (
        <ul className={styles.advisories}>
          {advisories.map((advisory) => (
            <li key={advisory.hazard}>
              <TriangleAlert size={16} aria-hidden="true" />
              {nameHazard(advisory)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The temperature, and what else the weather service and the clock say about the place. */
function describeSurroundings({ weather, elevation_ft, is_dark }: Checkpoint): string {
  const { temperature_f, visibility_miles: miles } = weather;
  return [
    `${temperature_f.toFixed(0)}°F`,
    is_dark ? 'dark' : 'daylight',
    miles !== null &&
      miles < 10 &&
      `visibility ${miles < 1 ? miles.toFixed(1) : miles.toFixed(0)} mi`,
    elevation_ft !== null && `elevation ${formatNumber(elevation_ft)} ft`,
  ]
    .filter(Boolean)
    .join(', ');
}

function Row({
  name,
  value,
  note,
  level,
}: {
  name: string;
  value: string;
  note?: string;
  level: Checkpoint['risk']['level'];
}) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>
        {value} {note && <small>{note}</small>}
      </td>
      <td data-level={level}>{RISK_LABELS[level]}</td>
    </tr>
  );
}
