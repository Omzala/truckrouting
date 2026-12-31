import type { RouteWarnings } from '../api/queries';
import type { TripPlan } from '../api/types';
import type { Deadline } from '../lib/deadline';
import type { Journey } from '../lib/journey';
import { NARROW, useMedia } from '../lib/useMedia';
import type { RoadEvent } from '../road/briefing';
import { RoadAhead } from '../road/RoadAhead';
import { useShownCheckpoint, useView } from '../state/view';
import { RoadChart } from '../timeline/RoadChart';
import { CLOSEST_INTERVAL, leavingAt, stoppingAt, type TripRequest } from '../trip/tripRequest';
import { toLocalTime } from '../lib/localTime';
import { CheckpointList } from './CheckpointList';
import { CompareTable } from './CompareTable';
import { DepartureOutlook } from './DepartureOutlook';
import { KeptNotice, type KeptPlan } from './KeptNotice';
import { RouteList } from './RouteList';
import { StopoverCard } from './StopoverCard';
import { panelId, tabId } from './Tabs';
import styles from './TripResults.module.css';

interface Props {
  trip: TripRequest;
  plan: TripPlan;
  journeys: Journey[];
  /** The selected route. */
  journey: Journey;
  events: RoadEvent[];
  /** Of every route, by its id. */
  warnings: Record<string, RouteWarnings | undefined>;
  deadline: Deadline | null;
  /** What the forecast has changed since the driver last looked at this trip. */
  change: string | null;
  /** Set if this plan is the one from last time. */
  kept: KeptPlan | null;
  onCheckAgain: () => Promise<void>;
  isPlanning: boolean;
  isOutdated: boolean;
  onPlan: (trip: TripRequest) => void;
  onOpenCheckpoint: (index: number) => void;
  onShowEvent: (event: RoadEvent) => void;
}

/** Everything about a planned trip, on three tabs. */
export function TripResults(props: Props) {
  const { trip, plan, journey, events, warnings, isOutdated, change, kept } = props;
  const tab = useView((view) => view.tab);
  const { hover, setRiding } = useView.getState();
  const pointed = useShownCheckpoint();
  const isNarrow = useMedia(NARROW);

  return (
    <div className={styles.results} data-stale={isOutdated || undefined}>
      <p className="visually-hidden" role="status">
        {plan.routes.length} routes found. Route {plan.recommendation.route_id} is recommended.
      </p>
      {plan.sources.weather_is_simulated && (
        <p className={styles.simulated}>
          <strong>Simulated storm.</strong> This is not a real forecast. Edit the trip to turn it
          off.
        </p>
      )}
      {!plan.sources.routes_are_for_trucks && (
        <p className={styles.caution}>
          <strong>These are car routes.</strong> The truck routing service doesn’t cover this trip
          right now. Check low bridges and weight limits yourself.
        </p>
      )}
      {change && <p className={styles.change}>{change}</p>}
      {kept && <KeptNotice plan={plan} kept={kept} onCheckAgain={props.onCheckAgain} />}

      <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} className={styles.panel}>
        {tab === 'routes' && <Routes {...props} />}
        {tab === 'road' && (
          <RoadAhead
            trip={trip}
            plan={plan}
            journey={journey}
            events={events}
            warnings={
              journey.route.warnings_token === null ? undefined : warnings[journey.route.id]
            }
            onShow={props.onShowEvent}
            onRide={() => {
              setRiding(true);
            }}
          />
        )}
        {tab === 'checkpoints' && isNarrow && (
          <RoadChart
            plan={plan}
            journey={journey}
            onPoint={hover}
            onOpen={props.onOpenCheckpoint}
          />
        )}
        {tab === 'checkpoints' && (
          <CheckpointList
            route={journey.route}
            plan={plan}
            pointed={pointed}
            onHover={hover}
            onOpen={props.onOpenCheckpoint}
            onCheckCloser={() => {
              props.onPlan({ ...trip, intervalMiles: CLOSEST_INTERVAL });
            }}
          />
        )}
      </div>
      <p className={styles.sources}>
        Routes from {plan.sources.routing}, weather from {plan.sources.weather}. Check posted signs
        and official closures before you drive.
      </p>
    </div>
  );
}

function Routes({
  trip,
  plan,
  journeys,
  journey,
  warnings,
  deadline,
  kept,
  isPlanning,
  onPlan,
}: Props) {
  const { chooseRoute } = useView.getState();
  // A plan from last time can't offer another one: that takes a new forecast.
  const isFresh = kept === null;
  const selectedId = journey.route.id;
  return (
    <>
      <RouteList
        trip={trip}
        plan={plan}
        journeys={journeys}
        warnings={warnings}
        deadline={deadline}
        selectedId={selectedId}
        onSelect={chooseRoute}
        aside={
          isFresh && (
            <StopoverCard
              plan={plan}
              stop={trip.stop}
              warnings={warnings}
              deadline={deadline}
              isPlanning={isPlanning}
              onChange={(stop) => {
                onPlan(stoppingAt(trip, stop));
              }}
            />
          )
        }
      />
      {isFresh && (
        <DepartureOutlook
          key={plan.corridor_token}
          plan={plan}
          deadline={deadline}
          isPlanning={isPlanning}
          onLeaveAt={(departure) => {
            onPlan(leavingAt(trip, toLocalTime(new Date(departure), trip.origin.timezone)));
          }}
        />
      )}
      <CompareTable plan={plan} selectedId={selectedId} onSelect={chooseRoute} />
    </>
  );
}
