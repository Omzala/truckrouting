import type { Ref } from 'react';

import { useRiskRules } from '../api/queries';
import type { Condition, RiskRules } from '../api/types';
import { formatNumber } from '../lib/format';
import { RISK_LABELS, RISK_LEVELS } from '../lib/risk';
import { RiskChip } from './RiskChip';
import styles from './RulesDialog.module.css';

const ROWS: { condition: Condition; name: string; digits: number }[] = [
  { condition: 'wind_mph', name: 'Wind, mph', digits: 0 },
  { condition: 'rain_in_per_hr', name: 'Rain, in/hr', digits: 2 },
  { condition: 'snow_in_per_hr', name: 'Snow, in/hr', digits: 1 },
];

/** How a risk level is decided. Filled from the API, so it always shows the rules in use. */
export function RulesDialog({ ref }: { ref: Ref<HTMLDialogElement> }) {
  const { data: rules } = useRiskRules();
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="rules-title"
      onClick={(event) => {
        // A press on the dialog itself, and not on its content, is a press on the backdrop.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className={styles.content}>
        <h2 id="rules-title">How risk is decided</h2>
        <p>
          Each checkpoint gets the weather forecast for the moment your truck arrives there. The
          worst of wind, rain and snow sets its level.
        </p>
        {rules && (
          <>
            <Thresholds rules={rules} />
            <h3>Heavy loads and wind</h3>
            <ul>
              {rules.load_rules.map(({ above_lb, wind_level, becomes }) => (
                <li key={above_lb}>
                  Over {formatNumber(above_lb)} lb, {RISK_LABELS[wind_level]} wind counts as{' '}
                  {RISK_LABELS[becomes]}.
                </li>
              ))}
            </ul>
          </>
        )}
        <h3>Which route is best</h3>
        <p>
          The one with the fewest No travel miles, then the fewest Severe miles, then the fewest
          High miles, then the lowest average risk. If routes are still tied, the fastest wins.
        </p>
        <form method="dialog">
          <button type="submit">Close</button>
        </form>
      </div>
    </dialog>
  );
}

function Thresholds({ rules }: { rules: RiskRules }) {
  return (
    <div className={styles.scroll}>
      <table>
        <thead>
          <tr>
            <td />
            {RISK_LEVELS.map((level) => (
              <th key={level} scope="col">
                <RiskChip level={level} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map(({ condition, name, digits }) => {
            const starts = rules.thresholds[condition];
            return (
              <tr key={condition}>
                <th scope="row">{name}</th>
                <td>under {starts[0]?.starts_at.toFixed(digits)}</td>
                {starts.map(({ level, starts_at, inclusive }) => (
                  <td key={level}>
                    {inclusive ? 'from' : 'over'} {starts_at.toFixed(digits)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
