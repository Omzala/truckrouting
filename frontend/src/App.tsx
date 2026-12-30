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
  emptyDraft,
  fromShareHash,
  toLocalTime,
  toRequest,
  toShareHash,
  type TripDraft,
  type TripRequest,
} from './trip/tripRequest';
import { TripSummary } from './trip/TripSummary';

// The map library is ten times the size of everything else, so the form does not wait for it.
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

  const { data: plan, error, isFetching, isPlaceholderData } = useTripPlan(trip);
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
              setDraft({ ...draft, ...change });
            }}
            onSubmit={() => {
              const request = toRequest(draft);
              if (request) submit(request);
            }}
            serverErrors={fields}
            isPlanning={isFetching}
            submitLabel={plan ? 'Update trip' : 'Plan trip'}
          />
        )}

        {error && !isFetching && (
          <p className={styles.problem} role="alert">
            {Object.values(fields)[0] ?? error.message}
          </p>
        )}
        {isFetching && !plan && (
          <p className={styles.progress} role="status">
            Finding three routes and checking the weather along each one.
          </p>
        )}
        {!trip && <Examples onPick={submit} />}

        {trip && plan && selected && !showsForm && (
          <div className={styles.results} data-stale={isPlaceholderData || undefined}>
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
            <RouteList trip={trip} plan={plan} selectedId={selectedId} onSelect={chooseRoute} />
            <DepartureOutlook
              key={plan.corridor_token}
              plan={plan}
              isPlanning={isFetching}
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
