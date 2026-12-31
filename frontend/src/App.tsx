import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';

import { ApiError } from './api/client';
import { useFreightOutlook, useTripPlan, useWarnings } from './api/queries';
import type { Route } from './api/types';
import styles from './App.module.css';
import { whereNow } from './drive/whereNow';
import { Header } from './Header';
import { keepApp } from './keepApp';
import { readDeadline } from './lib/deadline';
import { buildJourney, shiftAt } from './lib/journey';
import { nextQuarterHour } from './lib/localTime';
import { MapBoundary } from './map/MapBoundary';
import { buildBriefing, countTrouble, type RoadEvent } from './road/briefing';
import { Tabs } from './routes/Tabs';
import { TripResults } from './routes/TripResults';
import { corridorId, FreightBoard, tripAlong } from './start/FreightBoard';
import { useView } from './state/view';
import { clock } from './timeline/clock';
import { Examples } from './trip/Examples';
import { QuickEntry } from './trip/QuickEntry';
import { SavedTrips } from './trip/SavedTrips';
import { useSavedTrips } from './trip/savedTrips';
import { TripForm } from './trip/TripForm';
import {
  emptyDraft,
  fromShareHash,
  MAX_DRIVEN_HOURS,
  MAX_SHIFT_HOURS,
  toShareHash,
  type TripDraft,
  type TripRequest,
} from './trip/tripRequest';
import { TripSummary } from './trip/TripSummary';
import { useShortcuts } from './useShortcuts';

// The map library is about three times the size of the rest of the app, so the form does not wait
// for it.
const TripMap = lazy(() => import('./map/TripMap'));

/** Shows a checkpoint at the moment the truck gets there, so the heatmap matches its ETA. */
function openCheckpoint(route: Route, index: number) {
  clock.pause();
  clock.set((route.checkpoints[index]?.elapsed_seconds ?? 0) / 3600);
  useView.getState().open(index);
}

function showEvent({ seconds, checkpoint }: RoadEvent) {
  clock.pause();
  clock.set(seconds / 3600);
  useView.getState().open(checkpoint);
}

export function App() {
  const [shared] = useState(() => fromShareHash(location.hash));
  const [draft, setDraft] = useState<TripDraft>(() => shared ?? emptyDraft());
  const [trip, setTrip] = useState<TripRequest | null>(shared);
  const [isEditing, setIsEditing] = useState(shared === null);
  const [pointedFreight, setPointedFreight] = useState<string | null>(null);
  const quickEntry = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);

  const { preview, plan, kept, isOutdated, error, isPlanning } = useTripPlan(trip);
  const freight = useFreightOutlook(trip === null);
  const journeys = useMemo(() => plan?.routes.map(buildJourney) ?? [], [plan]);

  const { chosenRoute, theme, tab, isRiding, chooseRoute, setTab, setRiding } = useView();
  const selectedId = chosenRoute ?? trip?.stop?.routeId ?? plan?.recommendation.route_id ?? '';
  const journey = journeys.find(({ route }) => route.id === selectedId) ?? journeys[0];
  const warnings = useWarnings(trip, plan?.routes ?? NO_ROUTES);
  const onThisRoute = journey && warnings[journey.route.id]?.data;
  const events = useMemo(
    () => (journey ? buildBriefing(journey, onThisRoute) : []),
    [journey, onThisRoute],
  );
  const deadline = useMemo(
    () => (plan && trip ? readDeadline(trip.deliverBy, plan.destination_timezone) : null),
    [plan, trip],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Remember every finished plan, except the drills: those say nothing about the real road.
  const change = useSavedTrips((saved) => saved.change);
  const isReal = plan !== undefined && !plan.sources.weather_is_simulated;
  const isKept = kept !== null;
  useEffect(() => {
    if (!trip || !plan || !isReal || isOutdated || isKept) return;
    useSavedTrips.getState().save(trip, plan);
    void keepApp().catch(() => undefined); // then it opens without a signal, too
  }, [trip, plan, isReal, isOutdated, isKept]);

  // A trip that is under way opens at this moment, and not at its start.
  useEffect(() => {
    if (!plan || !isKept) return;
    const hour = (Date.now() - Date.parse(plan.departure)) / 3_600_000;
    if (hour > 0) clock.set(hour);
  }, [plan, isKept]);

  const submit = (request: TripRequest) => {
    setDraft(request);
    setTrip(request);
    setIsEditing(false);
    chooseRoute(null);
    setRiding(false);
    clock.pause();
    clock.set(0);
    history.replaceState(null, '', toShareHash(request));
  };

  /** Plans what is left of a trip, from where the driver is by now. */
  const checkAgain = async () => {
    if (!trip || !plan || !journey) return;
    const origin = await whereNow(plan, journey);
    if (!origin) return;
    const elapsed = (Date.now() - Date.parse(plan.departure)) / 1000;
    submit({
      ...trip,
      origin,
      departure: nextQuarterHour(origin.timezone),
      stop: null,
      drillDeparture: null,
      ...roundedUp(shiftAt(journey, Math.max(0, elapsed), trip)),
    });
  };

  const showsForm = isEditing || !plan || error !== null;
  // Another trip starts at the top of the page, and another tab at the top of its own content.
  useEffect(() => {
    // The content scrolls, or on a low screen the whole panel, or on a phone the page.
    scroll.current?.scrollTo(0, 0);
    scroll.current?.parentElement?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [showsForm, trip]);
  useEffect(() => {
    const [bar, content] = [tabs.current, scroll.current];
    if (!bar || !content) return;
    content.scrollTo(0, 0);
    const isCovered = content.getBoundingClientRect().top < bar.getBoundingClientRect().bottom - 1;
    if (isCovered) content.scrollIntoView();
  }, [tab]);

  const isStart = trip === null;
  const board = isStart ? freight.data : undefined;
  const planFreight = (id: string) => {
    const corridor = board?.corridors.find((candidate) => corridorId(candidate) === id);
    if (corridor) submit(tripAlong(corridor));
  };
  useShortcuts({
    routes: plan && !showsForm ? plan.routes.map(({ id }) => id) : [],
    focusEntry: () => quickEntry.current?.focus(),
  });

  const fields = error instanceof ApiError ? error.fields : {};
  return (
    <div
      className={styles.app}
      data-stage={showsForm ? (isStart ? 'start' : 'form') : 'results'}
      data-riding={isRiding || undefined}
      data-board={board !== undefined || undefined}
    >
      <main className={styles.panel} data-panel inert={isRiding}>
        <div className={styles.head} data-print="hide">
          <Header canShare={plan !== undefined && !showsForm} />
          {trip && plan && !showsForm && (
            <TripSummary
              trip={trip}
              plan={plan}
              route={journey?.route}
              deadline={deadline}
              onEdit={() => {
                setIsEditing(true);
              }}
            />
          )}
        </div>
        {!showsForm && (
          <div className={styles.tabs} data-print="hide" ref={tabs}>
            <Tabs
              tabs={[
                { id: 'routes', name: 'Routes' },
                { id: 'road', name: 'Road ahead', count: countTrouble(events) },
                { id: 'checkpoints', name: 'Checkpoints' },
              ]}
              selected={tab}
              onSelect={setTab}
            />
          </div>
        )}

        <div className={styles.scroll} ref={scroll}>
          {showsForm && (
            <>
              {isStart && (
                <>
                  <div className={styles.welcome}>
                    <h2>Where are you headed?</h2>
                    <p>
                      Haulcast checks the weather on every route for the time you’ll be there, and
                      picks the safest one.
                    </p>
                    <QuickEntry ref={quickEntry} onPlan={submit} />
                    <Examples onPick={submit} />
                  </div>
                  <SavedTrips onOpen={submit} />
                </>
              )}
              <TripForm
                draft={draft}
                onChange={(changes) => {
                  // A place can arrive after other fields have changed, so never build on an old
                  // draft.
                  setDraft((current) => ({ ...current, ...changes }));
                }}
                onSubmit={submit}
                serverErrors={fields}
                isPlanning={isPlanning}
                submitLabel={plan ? 'Update trip' : 'Plan trip'}
                status={
                  <>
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
                  </>
                }
              />
            </>
          )}
          {trip && plan && journey && !showsForm && (
            <TripResults
              trip={trip}
              plan={plan}
              journeys={journeys}
              journey={journey}
              events={events}
              warnings={warnings}
              deadline={deadline}
              change={isReal && !isOutdated && !isKept ? change : null}
              kept={kept}
              onCheckAgain={checkAgain}
              isPlanning={isPlanning}
              isOutdated={isOutdated}
              onPlan={submit}
              onOpenCheckpoint={(index) => {
                openCheckpoint(journey.route, index);
              }}
              onShowEvent={showEvent}
            />
          )}
        </div>
      </main>

      {board && (
        <div className={styles.board} data-panel>
          <FreightBoard
            outlook={board}
            pointed={pointedFreight}
            onPoint={setPointedFreight}
            onPlan={submit}
          />
        </div>
      )}

      <div className={styles.map} data-print="hide">
        <MapBoundary>
          <Suspense fallback={null}>
            <TripMap
              trip={trip}
              origin={draft.origin}
              destination={draft.destination}
              plan={plan}
              preview={plan ? undefined : preview}
              journeys={journeys}
              selectedId={selectedId}
              events={events}
              freight={board?.corridors ?? NO_CORRIDORS}
              pointedFreight={pointedFreight}
              onOpenCheckpoint={openCheckpoint}
              onPointFreight={setPointedFreight}
              onPlanFreight={planFreight}
              onCheckAgain={checkAgain}
            />
          </Suspense>
        </MapBoundary>
      </div>
    </div>
  );
}

/** To the next quarter of an hour, because rest that comes too late is worse than too early. */
const roundedUp = ({ drivenHours, waitedHours }: { drivenHours: number; waitedHours: number }) => ({
  drivenHours: Math.min(MAX_DRIVEN_HOURS, Math.ceil(drivenHours * 4) / 4),
  waitedHours: Math.min(MAX_SHIFT_HOURS, Math.ceil(waitedHours * 4) / 4),
});

const NO_CORRIDORS: never[] = [];
const NO_ROUTES: never[] = [];
