import { useEffect, useRef } from 'react';

import type { Condition, TripPlan } from '../api/types';
import type { LonLat } from '../lib/geo';
import { levelAt, RISK_LABELS, RISK_LEVELS, riskIndex } from '../lib/risk';
import { useView, type HeatmapLayer } from '../state/view';
import { clock } from '../timeline/clock';
import { readField, type WeatherField } from './heatmap/field';
import styles from './MapLegend.module.css';

const LAYERS: { id: HeatmapLayer; name: string }[] = [
  { id: 'risk', name: 'Risk' },
  { id: 'wind', name: 'Wind' },
  { id: 'rain', name: 'Rain' },
  { id: 'snow', name: 'Snow' },
  { id: 'off', name: 'Off' },
];

const CONDITIONS = {
  wind: { condition: 'wind_mph', unit: 'mph', digits: 0 },
  rain: { condition: 'rain_in_per_hr', unit: 'in/hr', digits: 2 },
  snow: { condition: 'snow_in_per_hr', unit: 'in/hr', digits: 1 },
} as const satisfies Record<string, { condition: Condition; unit: string; digits: number }>;

export type CursorListener = (place: LonLat | null) => void;

interface Props {
  plan: TripPlan;
  /** Null while the heatmap is loading. */
  field: WeatherField | null;
  hasFailed: boolean;
  onRetry: () => void;
  /** Reports the cursor's position on the map. Returns a function that stops it. */
  watchCursor: (listener: CursorListener) => () => void;
}

/** Chooses what the heatmap shows, and says what its colours mean for this load. */
export function MapLegend({ plan, field, hasFailed, onRetry, watchCursor }: Props) {
  const shown = useView((view) => view.heatmap);
  const setShown = useView((view) => view.setHeatmap);

  return (
    <section className={styles.legend} aria-label="Weather heatmap">
      <div className={styles.layers} role="group" aria-label="Show on the map">
        {LAYERS.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={shown === id}
            onClick={() => {
              setShown(id);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <Scale plan={plan} shown={shown} />
      {hasFailed ? (
        <p className={styles.status}>
          The heatmap didn’t load.{' '}
          <button type="button" onClick={onRetry}>
            Try again
          </button>
        </p>
      ) : (
        shown !== 'off' && (
          <CursorReading
            key={shown}
            plan={plan}
            field={field}
            shown={shown}
            watchCursor={watchCursor}
          />
        )
      )}
    </section>
  );
}

function Scale({ plan, shown }: { plan: TripPlan; shown: HeatmapLayer }) {
  const measured = shown === 'wind' || shown === 'rain' || shown === 'snow';
  const starts = measured ? plan.risk_starts[CONDITIONS[shown].condition] : null;
  const { unit = '', digits = 0 } = measured ? CONDITIONS[shown] : {};

  return (
    <ol className={styles.scale}>
      {RISK_LEVELS.map((level, i) => {
        const start = starts?.[i - 1];
        // A heavy load can make a level start where the next one does. Then it never occurs.
        if (start !== undefined && start === starts?.[i]) return null;
        return (
          <li key={level}>
            <i data-level={level} />
            {RISK_LABELS[level]}
            {starts && <small>{start === undefined ? `0 ${unit}` : start.toFixed(digits)}</small>}
          </li>
        );
      })}
    </ol>
  );
}

/** The weather under the cursor. Written straight to the page, since it follows the mouse. */
function CursorReading({
  plan,
  field,
  shown,
  watchCursor,
}: Pick<Props, 'plan' | 'field' | 'watchCursor'> & { shown: Exclude<HeatmapLayer, 'off'> }) {
  const output = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let cursor: LonLat | null = null;
    const update = () => {
      if (!output.current) return;
      const reading = field && cursor && readField(field, cursor, clock.hour);
      if (!field) output.current.textContent = 'Loading the forecast…';
      else if (!reading) output.current.textContent = 'Point at the map to read the forecast';
      else output.current.textContent = describeReading(reading, shown, plan);
    };
    const stopCursor = watchCursor((place) => {
      cursor = place;
      update();
    });
    const stopClock = clock.subscribe(update);
    return () => {
      stopCursor();
      stopClock();
    };
  }, [field, plan, shown, watchCursor]);

  return <p className={styles.status} ref={output} />;
}

function describeReading(
  reading: { wind: number; rain: number; snow: number },
  shown: Exclude<HeatmapLayer, 'off'>,
  { risk_starts }: TripPlan,
): string {
  const indexOf = (kind: keyof typeof CONDITIONS) =>
    riskIndex(reading[kind], risk_starts[CONDITIONS[kind].condition]);
  if (shown === 'risk') {
    const worst = Math.max(indexOf('wind'), indexOf('rain'), indexOf('snow'));
    const wet = Math.max(reading.rain, reading.snow) >= 0.01;
    const extra = reading.snow > reading.rain ? 'snow' : 'rain';
    return `${RISK_LABELS[levelAt(worst)]}: ${reading.wind.toFixed(0)} mph${
      wet ? `, ${reading[extra].toFixed(2)} in/hr ${extra}` : ''
    }`;
  }
  const { unit } = CONDITIONS[shown];
  const value = reading[shown].toFixed(shown === 'wind' ? 0 : 2);
  return `${value} ${unit}, ${RISK_LABELS[levelAt(indexOf(shown))]}`;
}
