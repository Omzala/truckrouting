import type { Route, TripPlan } from '../api/types';
import { formatDayClock, formatDuration, formatMiles, formatZone } from '../lib/format';
import { RISK_LABELS } from '../lib/risk';
import type { TripRequest } from '../trip/tripRequest';
import { describeHazards, explainChoice } from './explain';
import { HighwayShields } from './HighwayShields';
import { RiskStrip } from './RiskStrip';
import styles from './RouteList.module.css';

interface Props {
  trip: TripRequest;
  plan: TripPlan;
  selectedId: string;
  onSelect: (routeId: string) => void;
}

/** The recommended route on a guide sign, with the alternatives under it. */
export function RouteList({ trip, plan, selectedId, onSelect }: Props) {
  const { route_id, is_safe } = plan.recommendation;
  const best = plan.routes.find(({ id }) => id === route_id);
  const others = plan.routes.filter(({ id }) => id !== route_id);
  const fastest = Math.min(...plan.routes.map(({ travel_seconds }) => travel_seconds));
  if (!best) return null;

  const shared = { plan, fastest, onSelect };
  return (
    <section aria-label="Routes" className={styles.list}>
      <div className={styles.post} data-safe={is_safe}>
        <p className={styles.tab}>{is_safe ? 'Best route' : 'No safe route'}</p>
        <button
          type="button"
          className={styles.sign}
          aria-pressed={selectedId === best.id}
          onClick={() => {
            onSelect(best.id);
          }}
        >
          <span className={styles.signTop}>
            <span className={styles.letter}>{best.id}</span>
            <HighwayShields highways={best.highways} />
          </span>
          <span className={styles.destination}>
            <span>{trip.destination.label}</span>
            <span>{formatMiles(best.miles)}</span>
          </span>
          <RouteTimes route={best} {...shared} />
          <span className={styles.stripFrame}>
            <RiskStrip route={best} />
          </span>
          <span className={styles.why}>
            {is_safe
              ? explainChoice(plan)
              : `Every route crosses No travel weather. This one has the least: ${describeHazards(best) ?? ''}.`}
          </span>
        </button>
      </div>

      {others.map((route) => (
        <button
          key={route.id}
          type="button"
          className={styles.route}
          aria-pressed={selectedId === route.id}
          onClick={() => {
            onSelect(route.id);
          }}
        >
          <span className={styles.routeTop}>
            <span className={styles.letter}>{route.id}</span>
            <HighwayShields highways={route.highways} />
            <span className={styles.miles}>{formatMiles(route.miles)}</span>
          </span>
          <RouteTimes route={route} {...shared} />
          <RiskStrip route={route} />
          <span className={styles.hazards}>
            {describeHazards(route) ?? `${RISK_LABELS[route.worst]} risk at worst`}
          </span>
        </button>
      ))}
    </section>
  );
}

function RouteTimes({ route, plan, fastest }: { route: Route; plan: TripPlan; fastest: number }) {
  const zone = plan.destination_timezone;
  const extra = route.travel_seconds - fastest;
  return (
    <span className={styles.times}>
      <strong>{formatDuration(route.travel_seconds)}</strong>
      <span>
        Arrives {formatDayClock(route.arrival, zone)} {formatZone(route.arrival, zone)}
      </span>
      <small>
        {[
          extra >= 60 ? `${formatDuration(extra)} longer than the fastest` : 'Fastest',
          route.rest_seconds > 0 && `includes ${formatDuration(route.rest_seconds)} of rest`,
        ]
          .filter(Boolean)
          .join(', ')}
      </small>
    </span>
  );
}
