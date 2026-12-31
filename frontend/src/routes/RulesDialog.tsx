import { X } from 'lucide-react';
import type { Ref } from 'react';

import { useRiskRules } from '../api/queries';
import type { Condition, Hazard, RiskRules } from '../api/types';
import { formatNumber } from '../lib/format';
import { RISK_LABELS, RISK_LEVELS } from '../lib/risk';
import { nameHazard } from '../road/hazards';
import { SHORTCUTS } from '../useShortcuts';
import { RiskChip } from './RiskChip';
import styles from './RulesDialog.module.css';

const ROWS: { condition: Condition; name: string; digits: number }[] = [
  { condition: 'wind_mph', name: 'Wind, mph', digits: 0 },
  { condition: 'rain_in_per_hr', name: 'Rain, in/hr', digits: 2 },
  { condition: 'snow_in_per_hr', name: 'Snow, in/hr', digits: 1 },
];

const WATCHED: { hazard: Hazard; when: string }[] = [
  { hazard: 'crosswind', when: 'gusts push against the side of the trailer at 35 mph or more' },
  { hazard: 'ice', when: 'rain at 34°F or colder' },
  { hazard: 'low_visibility', when: 'half a mile or less' },
  { hazard: 'thunder', when: 'a thunderstorm is forecast' },
  { hazard: 'glare', when: 'the sun is low, in front of you, and not behind clouds' },
  { hazard: 'gelling', when: '15°F or colder' },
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
        <form method="dialog" className={styles.head}>
          <h2 id="rules-title">How risk is decided</h2>
          <button type="submit" aria-label="Close">
            <X size={20} aria-hidden="true" />
          </button>
        </form>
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
        <h3>What else is watched</h3>
        <p>
          These get a yellow sign on your road. They never change the risk level, which follows the
          table above.
        </p>
        <dl className={styles.hazards}>
          {WATCHED.map(({ hazard, when }) => (
            <div key={hazard}>
              <dt>{nameHazard({ hazard, side: null })}</dt>
              <dd>{when}</dd>
            </div>
          ))}
        </dl>
        <h3 className={styles.keyboard}>Keyboard</h3>
        <dl className={`${styles.hazards} ${styles.keyboard}`}>
          {SHORTCUTS.map(({ keys, does }) => (
            <div key={keys}>
              <dt>
                <kbd>{keys}</kbd>
              </dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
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
