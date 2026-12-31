import { X } from 'lucide-react';

import { formatNumber } from '../lib/format';
import { RiskChip } from '../routes/RiskChip';
import { isUnderWay, useSavedTrips } from './savedTrips';
import styles from './SavedTrips.module.css';
import { nextQuarterHour, toLocalTime } from '../lib/localTime';
import { fromShareHash, leavingAt, type TripRequest } from './tripRequest';

/** The last few trips, with how they looked. Opening one checks the forecast again. */
export function SavedTrips({ onOpen }: { onOpen: (trip: TripRequest) => void }) {
  const { trips, forget } = useSavedTrips();
  if (trips.length === 0) return null;
  return (
    <section className={styles.saved}>
      <h2>Your last trips</h2>
      <ul>
        {trips.map(({ hash, verdict }) => {
          const trip = fromShareHash(hash);
          if (!trip) return null;
          const name = `${trip.origin.label} to ${trip.destination.label}`;
          return (
            <li key={hash}>
              <button
                type="button"
                className={styles.open}
                onClick={() => {
                  onOpen(isUnderWay(trip, verdict) ? trip : stillAhead(trip));
                }}
              >
                <strong>{name}</strong>
                <span>
                  {isUnderWay(trip, verdict) && 'On the way, '}
                  route {verdict.routeId}, {formatNumber(trip.loadLb)} lb
                </span>
                <RiskChip level={verdict.worst} />
              </button>
              <button
                type="button"
                className={styles.forget}
                aria-label={`Forget ${name}`}
                onClick={() => {
                  forget(hash);
                }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      <p>Kept in this browser only.</p>
    </section>
  );
}

/** A trip from last week can still be planned again, leaving now. */
function stillAhead(trip: TripRequest): TripRequest {
  const now = toLocalTime(new Date(), trip.origin.timezone);
  return trip.departure >= now ? trip : leavingAt(trip, nextQuarterHour(trip.origin.timezone));
}
