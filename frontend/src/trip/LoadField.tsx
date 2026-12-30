import { useId } from 'react';

import { useRiskRules } from '../api/queries';
import type { RiskRules } from '../api/types';
import { formatNumber } from '../lib/format';
import { RISK_LABELS } from '../lib/risk';
import styles from './LoadField.module.css';
import form from './TripForm.module.css';
import { MAX_LOAD_LB } from './tripRequest';

interface Props {
  value: number;
  onChange: (pounds: number) => void;
  error?: string | undefined;
}

/** Load weight, with marks where the wind limits change. */
export function LoadField({ value, onChange, error }: Props) {
  const id = useId();
  const { data: rules } = useRiskRules();
  const shown = Number.isFinite(value) ? value : 0;

  return (
    <div className={form.field}>
      <div className={styles.heading}>
        <label className={form.label} htmlFor={id}>
          Load weight
        </label>
        <span className={styles.amount}>
          <input
            id={id}
            className={styles.number}
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_LOAD_LB}
            step={1}
            value={Number.isFinite(value) ? value : ''}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-effect`}
            onChange={(event) => {
              onChange(event.target.valueAsNumber);
            }}
          />
          lb
        </span>
      </div>
      <div className={styles.slider}>
        <input
          type="range"
          aria-label="Load weight in pounds"
          min={0}
          max={MAX_LOAD_LB}
          step={500}
          value={shown}
          style={{ '--filled': `${(shown / MAX_LOAD_LB) * 100}%` }}
          onChange={(event) => {
            onChange(Math.max(1, event.target.valueAsNumber));
          }}
        />
        {rules?.load_rules.map(({ above_lb }) => (
          <span
            key={above_lb}
            className={styles.mark}
            style={{ left: `calc(11px + (100% - 22px) * ${above_lb / MAX_LOAD_LB})` }}
          >
            {above_lb / 1000}k
          </span>
        ))}
      </div>
      <p className={error ? form.error : form.hint} id={`${id}-effect`}>
        {error ?? describeEffect(shown, rules)}
      </p>
    </div>
  );
}

/** "Over 40,000 lb: wind of 35 mph is Severe, and 45 mph is No travel." */
function describeEffect(pounds: number, rules: RiskRules | undefined): string {
  if (!rules) return ' ';
  const active = rules.load_rules.filter(({ above_lb }) => pounds > above_lb);
  if (active.length === 0) return 'No extra wind limits at this weight.';
  const effects = active
    .map(({ wind_level, becomes }) => ({
      mph: rules.thresholds.wind_mph.find(({ level }) => level === wind_level)?.starts_at ?? 0,
      becomes: RISK_LABELS[becomes],
    }))
    .sort((a, b) => a.mph - b.mph)
    .map(({ mph, becomes }) => `${mph} mph is ${becomes}`);
  const heaviest = Math.max(...active.map(({ above_lb }) => above_lb));
  return `Over ${formatNumber(heaviest)} lb: wind of ${effects.join(', and ')}.`;
}
