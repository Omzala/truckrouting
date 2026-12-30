import type { Route } from '../api/types';
import { formatMiles } from '../lib/format';
import { RISK_LABELS, RISK_LEVELS } from '../lib/risk';
import styles from './RiskStrip.module.css';

/** The road from start to end as a strip, coloured by risk. Its length is the route's miles. */
export function RiskStrip({ route }: { route: Route }) {
  return (
    <div className={styles.strip} role="img" aria-label={describe(route)}>
      {route.stretches.map(({ level, from_mile, to_mile }) => (
        <span
          key={from_mile}
          data-level={level}
          style={{ flexGrow: to_mile - from_mile }}
          title={`${RISK_LABELS[level]}: mile ${from_mile.toFixed(0)} to ${to_mile.toFixed(0)}`}
        />
      ))}
    </div>
  );
}

function describe({ miles_by_level: miles }: Route): string {
  const parts = RISK_LEVELS.filter((level) => miles[level] > 0).map(
    (level) => `${formatMiles(miles[level])} ${RISK_LABELS[level]}`,
  );
  return `Risk along the route: ${parts.join(', ')}`;
}
