import { LocateFixed, Pause, Play, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import type { TripPlan } from '../api/types';
import { formatDuration, formatMiles, formatNumber } from '../lib/format';
import { truckAt, type Journey } from '../lib/journey';
import type { RoadEvent } from '../road/briefing';
import { RoadSign } from '../road/RoadSign';
import { clock, LAST_HOUR, useClockHour, useIsPlaying } from '../timeline/clock';
import { Readout, Track } from '../timeline/Timeline';
import styles from './RideAlong.module.css';
import { useDriverPosition, type DriverPosition } from './useDriverPosition';

/** Hours of the trip that pass in a second. */
const SPEEDS = [
  { label: '1×', hoursPerSecond: 0.15 },
  { label: '2×', hoursPerSecond: 0.3 },
  { label: '5×', hoursPerSecond: 0.75 },
] as const;

interface Props {
  plan: TripPlan;
  journey: Journey;
  events: RoadEvent[];
  onCheckAgain: () => Promise<void>;
  onExit: () => void;
}

/** The trip from the driver's seat: the map follows the truck, and a sign says what comes next. */
export function RideAlong({ plan, journey, events, onCheckAgain, onExit }: Props) {
  const isPlaying = useIsPlaying();
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(SPEEDS[0]);
  const [followsMe, setFollowsMe] = useState(false);
  const position = useDriverPosition(followsMe, journey);
  const arrival = Math.min(LAST_HOUR, journey.route.travel_seconds / 3600);

  // A preview starts driving by itself, and stops when the driver leaves it.
  useEffect(() => {
    if (clock.hour >= arrival) clock.set(0);
    clock.play(SPEEDS[0].hoursPerSecond, arrival);
    return () => {
      clock.pause();
    };
  }, [arrival]);

  return (
    <>
      <NextSign journey={journey} events={events} />
      <section className={styles.bar} aria-label="Ride along" data-panel data-dock>
        <button
          type="button"
          className={styles.play}
          aria-label={isPlaying ? 'Pause the ride' : 'Drive on'}
          disabled={followsMe}
          onClick={() => {
            if (isPlaying) clock.pause();
            else clock.play(speed.hoursPerSecond, arrival);
          }}
        >
          {isPlaying ? <Pause size={22} /> : <Play size={22} />}
        </button>
        <Readout plan={plan} journey={journey} />
        <div className={styles.controls}>
          {SPEEDS.map((choice) => (
            <button
              key={choice.label}
              type="button"
              aria-pressed={choice === speed}
              aria-label={`Speed ${choice.label}`}
              disabled={followsMe}
              onClick={() => {
                setSpeed(choice);
                clock.play(choice.hoursPerSecond, arrival);
              }}
            >
              {choice.label}
            </button>
          ))}
          {'geolocation' in navigator && (
            <button
              type="button"
              className={styles.gps}
              aria-pressed={followsMe}
              onClick={() => {
                setFollowsMe(!followsMe);
              }}
            >
              <LocateFixed size={17} aria-hidden="true" />
              Follow me
            </button>
          )}
          <button type="button" className={styles.exit} onClick={onExit}>
            <X size={17} aria-hidden="true" />
            Leave
          </button>
        </div>
        <Track plan={plan} journey={journey} />
        {followsMe && (
          <div className={styles.position}>
            <p role="status">{describePosition(position)}</p>
            {(position.state === 'on-route' || position.state === 'away') && (
              <button type="button" onClick={() => void onCheckAgain()}>
                Check the rest from here
              </button>
            )}
          </div>
        )}
      </section>
    </>
  );
}

/** What comes next, large enough to read at a glance. */
function NextSign({ journey, events }: { journey: Journey; events: RoadEvent[] }) {
  const seconds = useClockHour() * 3600;
  // Dusk and a change of clocks are for the plan. On the road only what needs action is.
  const ahead = useMemo(
    () =>
      events.filter(
        ({ kind, warning }) =>
          !['leave', 'dusk', 'dawn', 'clocks'].includes(kind) && warning?.is_met !== false,
      ),
    [events],
  );
  const { mile, state } = truckAt(journey, seconds);
  const next = ahead.find((event) => event.seconds > seconds + 30);
  if (!next || state === 'arrived') return null;

  const miles = next.mile - mile;
  return (
    <aside className={styles.next} data-kind={next.kind} data-panel aria-label="What comes next">
      <RoadSign event={next} checkpoint={journey.route.checkpoints[next.checkpoint]} />
      <p>
        <strong>{next.title}</strong>
        <span>{next.detail}</span>
      </p>
      <p className={styles.distance}>
        <strong>{miles < 1 ? 'Here' : formatMiles(miles)}</strong>
        <span>in {formatDuration(next.seconds - seconds)}</span>
      </p>
    </aside>
  );
}

function describePosition(position: DriverPosition): string {
  switch (position.state) {
    case 'refused':
      return 'Your position is not available. Allow it in the browser’s settings.';
    case 'away':
      return `You are ${formatNumber(position.miles)} miles from this route.`;
    case 'on-route': {
      const { behindSeconds: behind } = position;
      if (Math.abs(behind) < 300) return 'On time.';
      return `${formatDuration(Math.abs(behind))} ${behind > 0 ? 'behind' : 'ahead of'} the plan.`;
    }
    default:
      return 'Finding you…';
  }
}
