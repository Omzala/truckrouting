import type { Place } from '../api/types';
import styles from './Examples.module.css';
import { emptyDraft, nextDeparture, type TripRequest } from './tripRequest';

const CHICAGO = place('Chicago, IL', 41.8756, -87.6244, 'America/Chicago');
const DENVER = place('Denver, CO', 39.7392, -104.9849, 'America/Denver');
const SEATTLE = place('Seattle, WA', 47.6038, -122.3301, 'America/Los_Angeles');
const SALT_LAKE_CITY = place('Salt Lake City, UT', 40.7596, -111.8868, 'America/Denver');
const CLEVELAND = place('Cleveland, OH', 41.4997, -81.6937, 'America/New_York');
const ALBANY = place('Albany, NY', 42.6512, -73.755, 'America/New_York');

const EXAMPLES: { from: Place; to: Place; loadLb: number }[] = [
  { from: CHICAGO, to: DENVER, loadLb: 42_000 },
  { from: SEATTLE, to: SALT_LAKE_CITY, loadLb: 35_000 },
  { from: CLEVELAND, to: ALBANY, loadLb: 24_000 },
];

/** Trips that can be planned with one click. */
export function Examples({ onPick }: { onPick: (trip: TripRequest) => void }) {
  return (
    <section className={styles.examples}>
      <h2>Or start from an example</h2>
      {EXAMPLES.map(({ from, to, loadLb }) => (
        <button
          key={from.label}
          type="button"
          onClick={() => {
            onPick({
              ...emptyDraft(),
              origin: from,
              destination: to,
              loadLb,
              departure: nextDeparture(from.timezone),
            });
          }}
        >
          <strong>
            {from.label} to {to.label}
          </strong>
          <span>{loadLb.toLocaleString('en-US')} lb</span>
        </button>
      ))}
    </section>
  );
}

function place(label: string, lat: number, lon: number, timezone: string): Place {
  return { label, detail: '', lat, lon, timezone };
}
