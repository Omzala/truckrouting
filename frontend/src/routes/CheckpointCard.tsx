import type { Checkpoint, TripPlan } from '../api/types';
import { formatDayClock, formatNumber, formatZone } from '../lib/format';
import { RISK_LABELS } from '../lib/risk';
import styles from './CheckpointCard.module.css';
import { RiskChip } from './RiskChip';

/** Everything known about one checkpoint. Opens on the map. */
export function CheckpointCard({ checkpoint, plan }: { checkpoint: Checkpoint; plan: TripPlan }) {
  const { weather, risk, eta, timezone } = checkpoint;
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
      <table>
        <tbody>
          <Row
            name="Wind"
            value={`${weather.wind_mph.toFixed(1)} mph`}
            note={weather.gust_mph === null ? '' : `gusts ${weather.gust_mph.toFixed(0)}`}
            level={risk.wind}
          />
          <Row name="Rain" value={`${weather.rain_in_per_hr.toFixed(2)} in/hr`} level={risk.rain} />
          <Row name="Snow" value={`${weather.snow_in_per_hr.toFixed(2)} in/hr`} level={risk.snow} />
        </tbody>
      </table>
      <p className={styles.note}>
        {risk.load_rule_applied
          ? `Raised to ${RISK_LABELS[risk.wind]} by the ${formatNumber(plan.load_lb)} lb load. `
          : ''}
        {weather.temperature_f.toFixed(0)}°F
      </p>
    </div>
  );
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
