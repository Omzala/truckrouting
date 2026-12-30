import { lazy, Suspense, useEffect, useMemo, useState } from 'react';

import { ApiError } from './api/client';
import { useTripPlan } from './api/queries';
import type { Route } from './api/types';
import styles from './App.module.css';
import { Header } from './Header';
import { buildJourney } from './lib/journey';
import { MapBoundary } from './map/MapBoundary';
import { CheckpointList } from './routes/CheckpointList';
import { DepartureOutlook } from './routes/DepartureOutlook';
import { RouteList } from './routes/RouteList';
import { useShownCheckpoint, useView } from './state/view';
import { clock } from './timeline/clock';
import { Examples } from './trip/Examples';
import { TripForm } from './trip/TripForm';
import {
  CLOSEST_INTERVAL,
  emptyDraft,
  fromShareHash,
  toLocalTime,
  toShareHash,
  type TripDraft,
  type TripRequest,
} from './trip/tripRequest';
import { TripSummary } from './trip/TripSummary';

// The map library is about three times the size of the rest of the app, so the form does not wait
// for it.
const TripMap = lazy(() => import('./map/TripMap'));

/** Shows a checkpoint at the moment the truck gets there, so the heatmap matches its ETA. */
function openCheckpoint(route: Route, index: number) {
  clock.pause();
  clock.set((route.checkpoints[index]?.elapsed_seconds ?? 0) / 3600);
  useView.getState().open(index);
}

export function App() {
  const [shared] = useState(() => fromShareHash(location.hash));
  const [draft, setDraft] = useState<TripDraft>(() => shared ?? emptyDraft());
  const [trip, setTrip] = useState<TripRequest | null>(shared);
  const [isEditing, setIsEditing] = useState(shared === null);

  const { preview, plan, isOutdated, error, isPlanning } = useTripPlan(trip);
  const journeys = useMemo(() => plan?.routes.map(buildJourney) ?? [], [plan]);

  const { chosenRoute, theme, chooseRoute, hover } = useView();
  const checkpoint = useShownCheckpoint();
  const selectedId = chosenRoute ?? plan?.recommendation.route_id ?? '';
  const selected = plan?.routes.find(({ id }) => id === selectedId);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const submit = (request: TripRequest) => {
    setDraft(request);
    setTrip(request);
    setIsEditing(false);
    chooseRoute(null);
    clock.pause();
    clock.set(0);
    history.replaceState(null, '', toShareHash(request));
  };

  const showsForm = isEditing || !plan || error !== null;
  const fields = error instanceof ApiError ? error.fields : {};
  return (
    <div className={styles.app} data-stage={plan && !showsForm ? 'results' : 'form'}>
      <main className={styles.panel}>
        <Header canShare={plan !== undefined && !showsForm} />

        {trip && plan && !showsForm ? (
          <TripSummary
            trip={trip}
            plan={plan}
            onEdit={() => {
              setIsEditing(true);
            }}
          />
        ) : (
          <TripForm
            draft={draft}
            onChange={(change) => {
              // A place can arrive after other fields have changed, so never build on an old draft.
              setDraft((current) => ({ ...current, ...change }));
            }}
            onSubmit={submit}
            serverErrors={fields}
            isPlanning={isPlanning}
            submitLabel={plan ? 'Update trip' : 'Plan trip'}
          />
        )}

        {error && !isPlanning && (
          <p className={styles.problem} role="alert">
            {Object.values(fields)[0] ?? error.message}
          </p>
        )}
        {isPlanning && !plan && (
          <p className={styles.progress} role="status">
            {preview
              ? `Found ${preview.length} routes. Checking the weather along them, for the time you’ll be there.`
              : 'Finding your routes.'}
          </p>
        )}
        {!trip && <Examples onPick={submit} />}

        {trip && plan && selected && !showsForm && (
          <div className={styles.results} data-stale={isOutdated || undefined}>
            <p className="visually-hidden" role="status">
              {plan.routes.length} routes found. Route {plan.recommendation.route_id} is
              recommended.
            </p>
            {plan.sources.weather_is_simulated && (
              <p className={styles.simulated}>
                <strong>Simulated storm.</strong> This is not a real forecast. Edit the trip to turn
                it off.
              </p>
            )}
            {!plan.sources.routes_are_for_trucks && (
              <p className={styles.caution}>
                <strong>These are car routes.</strong> The truck routing service doesn’t cover this
                trip right now. Check low bridges and weight limits yourself.
              </p>
            )}
            <RouteList trip={trip} plan={plan} selectedId={selectedId} onSelect={chooseRoute} />
            <DepartureOutlook
              key={plan.corridor_token}
              plan={plan}
              isPlanning={isPlanning}
              onLeaveAt={(departure) => {
                submit({
                  ...trip,
                  departure: toLocalTime(new Date(departure), trip.origin.timezone),
                });
              }}
            />
            <CheckpointList
              route={selected}
              plan={plan}
              pointed={checkpoint}
              onHover={hover}
              onOpen={(index) => {
                openCheckpoint(selected, index);
              }}
              onCheckCloser={() => {
                submit({ ...trip, intervalMiles: CLOSEST_INTERVAL });
              }}
            />
            <p className={styles.sources}>
              Routes from {plan.sources.routing}, weather from {plan.sources.weather}. Check posted
              signs and official closures before you drive.
            </p>
          </div>
        )}
      </main>

      <div className={styles.map}>
        <MapBoundary>
          <Suspense fallback={null}>
            <TripMap
              origin={draft.origin}
              destination={draft.destination}
              plan={plan}
              preview={plan ? undefined : preview}
              journeys={journeys}
              selectedId={selectedId}
              onOpenCheckpoint={openCheckpoint}
            />
          </Suspense>
        </MapBoundary>
      </div>
    </div>
  );
}
