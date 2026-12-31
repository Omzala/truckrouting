import { BedDouble, Coffee, Hourglass } from 'lucide-react';

import type { Advisory, Checkpoint, Rest, Route, TripPlan } from '../api/types';
import { describeWeather, formatDayClock, formatNumber } from '../lib/format';
import { nameRest } from '../lib/rest';
import { HAZARD_ICONS, nameHazard } from '../road/hazards';
import { CLOSEST_INTERVAL } from '../trip/tripRequest';
import { CheckpointCard } from './CheckpointCard';
import styles from './CheckpointList.module.css';
import { ConditionIcon } from './ConditionIcon';
import { RiskChip } from './RiskChip';

/** With fewer checkpoints than this, it is worth looking closer. */
const FEW_CHECKPOINTS = 6;

interface Props {
  route: Route;
  plan: TripPlan;
  /** Index of the checkpoint that is shown on the map. */
  pointed: number | null;
  onHover: (index: number | null) => void;
  onOpen: (index: number) => void;
  /** Plans the trip again with the closest spacing. */
  onCheckCloser: () => void;
}

type Stop =
  { seconds: number; index: number; checkpoint: Checkpoint } | { seconds: number; rest: Rest };

/** Every checkpoint in driving order, with the rest stops between them. */
export function CheckpointList({ route, plan, pointed, onHover, onOpen, onCheckCloser }: Props) {
  const stops: Stop[] = [
    ...route.checkpoints.map((checkpoint, index) => ({
      seconds: checkpoint.elapsed_seconds,
      index,
      checkpoint,
    })),
    ...route.rests.map((rest) => ({ seconds: rest.starts_after_seconds, rest })),
  ].sort((a, b) => a.seconds - b.seconds);

  return (
    <section>
      <h2 className={styles.heading}>
        {route.checkpoints.length} checkpoints on route {route.id}
      </h2>
      {route.checkpoints.length < FEW_CHECKPOINTS && plan.interval_miles > CLOSEST_INTERVAL && (
        <p className={styles.hint}>
          A small storm could fit between checkpoints {plan.interval_miles} miles apart.{' '}
          <button type="button" onClick={onCheckCloser}>
            Check every {CLOSEST_INTERVAL} miles
          </button>
        </p>
      )}
      <ol
        className={styles.list}
        onPointerLeave={() => {
          onHover(null);
        }}
      >
        {stops.map((stop) =>
          'rest' in stop ? (
            <RestStop key={`rest-${stop.seconds}`} rest={stop.rest} />
          ) : (
            <li key={stop.index}>
              <button
                type="button"
                className={styles.checkpoint}
                data-pointed={pointed === stop.index || undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse') onHover(stop.index);
                }}
                onClick={() => {
                  onOpen(stop.index);
                }}
              >
                <CheckpointRow checkpoint={stop.checkpoint} />
              </button>
              {pointed === stop.index && (
                // Only on phones, where a card on the map would cover the map.
                <div className={styles.details}>
                  <CheckpointCard checkpoint={stop.checkpoint} plan={plan} />
                </div>
              )}
            </li>
          ),
        )}
      </ol>
    </section>
  );
}

function CheckpointRow({ checkpoint }: { checkpoint: Checkpoint }) {
  const { eta, timezone, near, mile, weather, risk, advisories } = checkpoint;
  return (
    <>
      <span className={styles.place}>
        <strong>{near ?? 'Open road'}</strong>
        <span>
          {formatDayClock(eta, timezone)}, mile {formatNumber(mile)}
        </span>
      </span>
      <span className={styles.weather}>
        <span className={styles.readings}>
          {describeWeather(weather).map(({ kind, text }) => (
            <span key={kind}>
              <ConditionIcon kind={kind} /> {text}
            </span>
          ))}
        </span>
        {advisories[0] && <HazardMark advisory={advisories[0]} />}
        <RiskChip level={risk.level} />
      </span>
    </>
  );
}

/** The first thing to watch out for there. Opening the checkpoint shows them all. */
function HazardMark({ advisory }: { advisory: Advisory }) {
  const Icon = HAZARD_ICONS[advisory.hazard];
  return (
    <span className={styles.hazard} role="img" aria-label={nameHazard(advisory)}>
      <Icon size={13} aria-hidden="true" />
    </span>
  );
}

const REST_ICONS = { off_duty: BedDouble, break: Coffee, wait: Hourglass };

function RestStop({ rest }: { rest: Rest }) {
  const Icon = REST_ICONS[rest.kind];
  return (
    <li className={styles.rest}>
      <Icon size={17} aria-hidden="true" />
      {nameRest(rest)}
      {rest.near && ` around ${rest.near}`}
    </li>
  );
}
