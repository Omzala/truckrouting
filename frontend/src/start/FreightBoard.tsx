import type { FreightCorridor, FreightOutlook } from '../api/types';
import { formatDayClock, formatNumber } from '../lib/format';
import { nextQuarterHour } from '../lib/localTime';
import { HighwayShields } from '../routes/HighwayShields';
import { RiskChip } from '../routes/RiskChip';
import { emptyDraft, type TripRequest } from '../trip/tripRequest';
import styles from './FreightBoard.module.css';

interface Props {
  outlook: FreightOutlook;
  /** The corridor that stands out on the map. */
  pointed: string | null;
  onPoint: (corridor: string | null) => void;
  onPlan: (trip: TripRequest) => void;
}

export const corridorId = ({ highway, area }: FreightCorridor) => `${highway} ${area}`;

/** Where it is rough right now: the busiest truck routes, hour by hour, the worst first. */
export function FreightBoard({ outlook, pointed, onPoint, onPlan }: Props) {
  const rough = outlook.corridors.filter(({ worst }) => worst.risk.level !== 'low').length;
  return (
    <section
      className={styles.board}
      aria-label="Freight corridors"
      onPointerLeave={() => {
        onPoint(null);
      }}
    >
      <header>
        <h2>Freight corridors</h2>
        <p>
          {rough === 0
            ? 'Calm on every one of them for the next 24 hours.'
            : `${rough} of ${outlook.corridors.length} have rough weather in the next 24 hours.`}
        </p>
      </header>
      <ol>
        {outlook.corridors.map((corridor) => {
          const id = corridorId(corridor);
          return (
            <li key={id}>
              <button
                type="button"
                data-pointed={pointed === id || undefined}
                onPointerEnter={() => {
                  onPoint(id);
                }}
                onFocus={() => {
                  onPoint(id);
                }}
                onClick={() => {
                  onPlan(tripAlong(corridor));
                }}
              >
                <HighwayShields highways={[corridor.highway]} />
                <span className={styles.name}>
                  <strong>{corridor.area}</strong>
                  <span className={styles.hours} aria-hidden="true">
                    {corridor.levels.map((level, hour) => (
                      <i key={hour} data-level={level} />
                    ))}
                  </span>
                  {corridor.worst.risk.level !== 'low' && <small>{describeWorst(corridor)}</small>}
                </span>
                <RiskChip level={corridor.worst.risk.level} />
                <span className="visually-hidden">
                  Plan {corridor.origin.label} to {corridor.destination.label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <footer>
        <span>Now</span>
        <span>In 24 h</span>
        <p>For a {formatNumber(outlook.load_lb)} lb load. Choose one to plan it.</p>
      </footer>
    </section>
  );
}

const describeWorst = ({ worst: { near, time, timezone } }: FreightCorridor) =>
  `Near ${near}, ${formatDayClock(time, timezone)}`;

export const tripAlong = ({ origin, destination }: FreightCorridor): TripRequest => ({
  ...emptyDraft(),
  origin,
  destination,
  departure: nextQuarterHour(origin.timezone),
});
