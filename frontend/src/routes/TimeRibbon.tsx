import { useMemo } from 'react';

import { formatMiles } from '../lib/format';
import { timeBlocks, type Journey } from '../lib/journey';
import { RISK_LABELS, RISK_LEVELS } from '../lib/risk';
import styles from './TimeRibbon.module.css';

interface Props {
  journey: Journey;
  /** Seconds that the full width stands for, so that several ribbons can be compared. */
  span: number;
}

/** A trip as a ribbon of time: coloured by risk while driving, and striped while resting. */
export function TimeRibbon({ journey, span }: Props) {
  const blocks = useMemo(() => timeBlocks(journey), [journey]);
  const width = (seconds: number) => `${(seconds / span) * 100}%`;
  return (
    <span
      className={styles.ribbon}
      role="img"
      aria-label={describe(journey)}
      style={{ width: width(journey.route.travel_seconds) }}
    >
      {blocks.map((block) => (
        <i
          key={block.from}
          data-level={block.kind === 'driving' ? block.level : 'rest'}
          style={{ flexGrow: block.to - block.from }}
        />
      ))}
    </span>
  );
}

function describe({ route }: Journey): string {
  const parts = RISK_LEVELS.filter((level) => route.miles_by_level[level] > 0).map(
    (level) => `${formatMiles(route.miles_by_level[level])} ${RISK_LABELS[level]}`,
  );
  return `Risk along the route: ${parts.join(', ')}`;
}
