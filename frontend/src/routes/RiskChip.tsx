import { RISK_LABELS, type RiskLevel } from '../lib/risk';
import styles from './RiskChip.module.css';

/** A risk level by name, on its colour. */
export function RiskChip({ level }: { level: RiskLevel }) {
  return (
    <span className={styles.chip} data-level={level}>
      {RISK_LABELS[level]}
    </span>
  );
}
