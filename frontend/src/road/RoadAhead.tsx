import { Navigation, Printer, Siren, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { RouteWarnings } from '../api/queries';
import type { RoadsidePlace, TripPlan } from '../api/types';
import { formatDayClock, formatDuration, formatMiles, formatNumber } from '../lib/format';
import type { Journey } from '../lib/journey';
import { clock } from '../timeline/clock';
import type { TripRequest } from '../trip/tripRequest';
import { namesInForce, type RoadEvent } from './briefing';
import { canSpeak, narrate } from './narrate';
import styles from './RoadAhead.module.css';
import { RoadSign } from './RoadSign';

interface Props {
  trip: TripRequest;
  plan: TripPlan;
  journey: Journey;
  events: RoadEvent[];
  /** Undefined for a simulated trip, which has no official warnings. */
  warnings: RouteWarnings | undefined;
  /** Shows an event on the map, at the time it happens. */
  onShow: (event: RoadEvent) => void;
  onRide: () => void;
}

/** The trip as a road, with a sign for everything the driver should know, in driving order. */
export function RoadAhead({ trip, plan, journey, events, warnings, onShow, onRide }: Props) {
  const { route } = journey;
  const current = useCurrentEvent(events);
  const inForce = namesInForce(warnings?.data);
  const { isReading, start, stop } = useReader(events, onShow);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!isReading) return;
    list.current?.children[current]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [current, isReading]);

  return (
    <section className={styles.ahead} aria-label={`The road ahead on route ${route.id}`}>
      <div className={styles.title}>
        <h2>
          {trip.origin.label} to {trip.destination.label}
        </h2>
        <p>
          Route {route.id} on {route.highways.join(', ') || 'local roads'}:{' '}
          {formatMiles(route.miles)}, {formatDuration(route.travel_seconds)}. Forecast for a
          departure on {formatDayClock(plan.departure, plan.origin_timezone)} with{' '}
          {formatNumber(plan.load_lb)} lb.
        </p>
      </div>

      <div className={styles.actions} data-print="hide">
        <button type="button" onClick={onRide}>
          <Navigation size={17} aria-hidden="true" />
          Ride along
        </button>
        {canSpeak() && (
          <button type="button" aria-pressed={isReading} onClick={isReading ? stop : start}>
            {isReading ? (
              <Square size={16} aria-hidden="true" />
            ) : (
              <Volume2 size={18} aria-hidden="true" />
            )}
            {isReading ? 'Stop' : 'Listen'}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            window.print();
          }}
        >
          <Printer size={17} aria-hidden="true" />
          Print
        </button>
      </div>

      {inForce.length > 0 && (
        <p className={styles.inForce}>
          <Siren size={20} aria-hidden="true" />
          <span>
            <strong>Official warnings on your way:</strong> {inForce.join(', ')}
          </span>
        </p>
      )}

      <ol className={styles.road} ref={list}>
        {events.map((event, i) => (
          <li
            key={event.id}
            data-kind={event.kind}
            data-dark={isDark(journey, event.seconds) || undefined}
            aria-current={i === current ? 'step' : undefined}
          >
            <span className={styles.lane}>
              <RoadSign event={event} checkpoint={route.checkpoints[event.checkpoint]} />
            </span>
            <div className={styles.text}>
              <button
                type="button"
                onClick={() => {
                  onShow(event);
                }}
              >
                <span className={styles.when}>
                  {event.time}
                  <span>{event.mile > 0 && `mile ${formatNumber(event.mile)}`}</span>
                </span>
                <strong>{event.title}</strong>
                <span className={styles.detail}>{event.detail}</span>
              </button>
              {event.rest && event.rest.parking.length > 0 && (
                <Parking places={event.rest.parking} />
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className={styles.note}>
        {warnings?.isError && 'Official warnings could not be checked. '}
        {warnings?.data && 'Official warnings from the National Weather Service. '}
        Check posted signs and official closures before you drive.
      </p>
    </section>
  );
}

function Parking({ places }: { places: RoadsidePlace[] }) {
  return (
    <ul className={styles.parking} aria-label="Where to park">
      {places.map((place) => (
        <li key={`${place.name}/${place.mile}`}>
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lon}`}
            target="_blank"
            rel="noreferrer"
          >
            {place.name}
          </a>
          <span>
            {place.near && `${place.near}, `}mile {formatNumber(place.mile)}
          </span>
        </li>
      ))}
    </ul>
  );
}

const isDark = ({ route }: Journey, seconds: number) =>
  route.nights.some(
    ({ from_seconds, to_seconds }) => seconds >= from_seconds && seconds < to_seconds,
  );

/** The last event that has begun. Changes a few times a trip, not on every frame of it. */
function useCurrentEvent(events: RoadEvent[]): number {
  return useSyncExternalStore(
    (onChange) => clock.subscribe(onChange),
    () => {
      const now = clock.hour * 3600 + 1;
      return Math.max(
        0,
        events.findLastIndex(({ seconds }) => seconds <= now),
      );
    },
  );
}

function useReader(events: RoadEvent[], onShow: (event: RoadEvent) => void) {
  const stopReading = useRef<(() => void) | null>(null);
  const [isReading, setIsReading] = useState(false);

  const stop = () => {
    stopReading.current?.();
    stopReading.current = null;
    setIsReading(false);
  };
  const start = () => {
    clock.pause();
    setIsReading(true);
    stopReading.current = narrate(events, onShow, stop);
  };

  // Another route or tab: its story is not this one.
  useEffect(
    () => () => {
      stopReading.current?.();
      stopReading.current = null;
      setIsReading(false);
    },
    [events],
  );
  return { isReading, start, stop };
}
