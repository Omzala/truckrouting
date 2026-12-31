import { useId } from 'react';

import type { TripPlan } from '../api/types';
import { usePreferences } from '../state/preferences';
import styles from './CompareTable.module.css';
import { bestOf, compareRoutes } from './facts';

interface Props {
  plan: TripPlan;
  selectedId: string;
  onSelect: (routeId: string) => void;
}

/** The routes side by side, for what the ranking does not weigh: fuel, darkness, height, cold. */
export function CompareTable({ plan, selectedId, onSelect }: Props) {
  const id = useId();
  const { milesPerGallon, dieselPrice, set } = usePreferences();
  if (plan.routes.length < 2) return null;
  const facts = compareRoutes(plan, { milesPerGallon, dieselPrice });
  return (
    <section className={styles.compare}>
      <h2 id={id}>Side by side</h2>
      <table aria-labelledby={id}>
        <thead>
          <tr>
            <td />
            {plan.routes.map((route) => (
              <th key={route.id} scope="col">
                <button
                  type="button"
                  aria-pressed={route.id === selectedId}
                  aria-label={`Choose route ${route.id}`}
                  onClick={() => {
                    onSelect(route.id);
                  }}
                >
                  {route.id}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {facts.map((fact) => {
            const best = bestOf(fact);
            return (
              <tr key={fact.name}>
                <th scope="row">{fact.name}</th>
                {fact.values.map((value, i) => (
                  <td key={plan.routes[i]?.id} data-best={i === best || undefined}>
                    {value === null ? '–' : fact.format(value)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={styles.fuel}>
        Diesel at
        <label>
          $
          <input
            type="number"
            aria-label="Price of diesel, dollars per gallon"
            inputMode="decimal"
            min={1}
            max={20}
            step={0.01}
            defaultValue={dieselPrice}
            onChange={(event) => {
              const price = event.target.valueAsNumber;
              if (price > 0) set({ dieselPrice: price });
            }}
          />
        </label>
        a gallon and
        <label>
          <input
            type="number"
            aria-label="Miles per gallon"
            inputMode="decimal"
            min={2}
            max={20}
            step={0.1}
            defaultValue={milesPerGallon}
            onChange={(event) => {
              const miles = event.target.valueAsNumber;
              if (miles > 0) set({ milesPerGallon: miles });
            }}
          />
          mpg
        </label>
      </p>
    </section>
  );
}
