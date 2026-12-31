import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import 'maplibre-gl/dist/maplibre-gl.css';

import { useCorridor } from '../api/queries';
import type { FreightCorridor, Place, Route, RoutePreview, TripPlan } from '../api/types';
import { RideAlong } from '../drive/RideAlong';
import { decodePolyline } from '../lib/geo';
import type { Journey } from '../lib/journey';
import type { RoadEvent } from '../road/briefing';
import { CheckpointCard } from '../routes/CheckpointCard';
import { useShownCheckpoint, useView } from '../state/view';
import { clock } from '../timeline/clock';
import { Timeline } from '../timeline/Timeline';
import { drawCorridorMask } from './heatmap/corridorMask';
import { buildField } from './heatmap/field';
import { MapLegend, type CursorListener } from './MapLegend';
import styles from './map.module.css';
import panels from './TripMap.module.css';
import type { TripRequest } from '../trip/tripRequest';
import { TripMapController } from './TripMapController';
import { buildWind } from './wind/flow';

interface Props {
  trip: TripRequest | null;
  origin: Place | null;
  destination: Place | null;
  plan: TripPlan | undefined;
  /** Routes whose weather is still being checked. */
  preview: RoutePreview[] | undefined;
  journeys: Journey[];
  selectedId: string;
  events: RoadEvent[];
  /** The country's freight corridors, while there is no trip to show. */
  freight: FreightCorridor[];
  pointedFreight: string | null;
  onOpenCheckpoint: (route: Route, index: number) => void;
  onPointFreight: (corridor: string | null) => void;
  onPlanFreight: (corridor: string) => void;
  /** Plans what is left of the trip, from where the driver is now. */
  onCheckAgain: () => Promise<void>;
}

/** The map with everything on it. Hands each change to the controller, which draws it. */
export default function TripMap({
  trip,
  origin,
  destination,
  plan,
  preview,
  journeys,
  selectedId,
  events,
  freight,
  pointedFreight,
  onOpenCheckpoint,
  onPointFreight,
  onPlanFreight,
  onCheckAgain,
}: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const cursorListeners = useRef(new Set<CursorListener>());
  const [controller, setController] = useState<TripMapController | null>(null);
  const [popup] = useState(() => document.createElement('div'));

  const theme = useView((view) => view.theme);
  const shown = useView((view) => view.heatmap);
  const pointed = useShownCheckpoint();
  const opened = useView((view) => view.opened);
  const isRiding = useView((view) => view.isRiding);

  const journey = journeys.find(({ route }) => route.id === selectedId);
  const openCheckpoint = (index: number) => {
    if (journey) onOpenCheckpoint(journey.route, index);
  };
  // The map outlives every render, so it calls whatever these are at the time.
  const latest = useRef({ openCheckpoint, onPointFreight, onPlanFreight });
  useEffect(() => {
    latest.current = { openCheckpoint, onPointFreight, onPlanFreight };
  });

  useEffect(() => {
    if (!container.current) return;
    const { chooseRoute, hover, open } = useView.getState();
    const created = new TripMapController(container.current, useView.getState().theme, {
      onRouteClick: chooseRoute,
      onCheckpointHover: hover,
      onCheckpointClick: (index) => {
        latest.current.openCheckpoint(index);
      },
      onFreightHover: (corridor) => {
        latest.current.onPointFreight(corridor);
      },
      onFreightClick: (corridor) => {
        latest.current.onPlanFreight(corridor);
      },
      onBackgroundClick: () => {
        open(null);
      },
      onCursor: (place) => {
        cursorListeners.current.forEach((listener) => {
          listener(place);
        });
      },
    });
    setController(created);
    const stopClock = clock.subscribe((hour) => {
      created.setHour(hour);
    });
    return () => {
      stopClock();
      created.destroy();
      setController(null);
    };
  }, []);

  useEffect(() => controller?.setTheme(theme), [controller, theme]);
  useEffect(() => controller?.setShown(shown), [controller, shown]);
  useEffect(() => controller?.setEnds(origin, destination), [controller, origin, destination]);
  useEffect(() => controller?.setFreight(freight), [controller, freight]);
  useEffect(() => controller?.pointAtFreight(pointedFreight), [controller, pointedFreight]);
  useEffect(() => controller?.setTrip(journeys), [controller, journeys]);
  const previewLines = useMemo(
    () => preview?.map(({ geometry }) => decodePolyline(geometry)) ?? [],
    [preview],
  );
  useEffect(() => controller?.setPreview(previewLines), [controller, previewLines]);
  useEffect(() => controller?.selectRoute(selectedId), [controller, journeys, selectedId]);
  useEffect(
    () => controller?.pointAt(pointed, popup),
    [controller, journeys, selectedId, pointed, popup],
  );

  useEffect(() => {
    if (opened !== null) controller?.reveal(opened);
  }, [controller, opened]);
  useEffect(() => controller?.setRiding(isRiding), [controller, isRiding, journeys, selectedId]);

  // The board with the corridors has just taken its place beside the map.
  const hasFreight = freight.length > 0;
  useEffect(() => {
    if (hasFreight) controller?.frameCountry();
  }, [controller, hasFreight]);

  // Show the whole trip when it is planned, and the two ends while it is still being entered.
  useEffect(() => {
    if (!controller) return;
    if (journeys.length > 0) controller.frame(journeys.flatMap(({ points }) => points));
    else if (previewLines.length > 0) controller.frame(previewLines.flat());
    else if (origin && destination) {
      controller.frame([
        [origin.lon, origin.lat],
        [destination.lon, destination.lat],
      ]);
    }
  }, [controller, journeys, previewLines, origin, destination]);

  const corridor = useCorridor(trip, plan?.corridor_token);
  const heatmap = useMemo(() => {
    if (!corridor.data || !plan) return null;
    const field = buildField(corridor.data);
    const lines = journeys.map(({ points }) => points);
    const mask = drawCorridorMask(lines, corridor.data.grid.half_width_miles, field);
    return { field, mask, starts: plan.risk_starts };
  }, [corridor.data, journeys, plan]);
  useEffect(() => controller?.setHeatmap(heatmap), [controller, heatmap]);
  const wind = useMemo(() => (corridor.data ? buildWind(corridor.data) : null), [corridor.data]);
  useEffect(() => controller?.setWind(wind), [controller, wind]);

  const watchCursor = useCallback((listener: CursorListener) => {
    const listeners = cursorListeners.current;
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);

  useControlsAbove(wrap, '[data-dock]');

  const checkpoint = pointed === null ? undefined : journey?.route.checkpoints[pointed];
  return (
    <div className={styles.wrap} ref={wrap}>
      <div className={styles.canvas} ref={container} />
      {plan && journey && (
        <>
          <div className={panels.legend} data-panel>
            <MapLegend
              plan={plan}
              field={heatmap?.field ?? null}
              hasFailed={corridor.isError}
              onRetry={() => void corridor.refetch()}
              watchCursor={watchCursor}
            />
          </div>
          {isRiding ? (
            <RideAlong
              plan={plan}
              journey={journey}
              events={events}
              onCheckAgain={onCheckAgain}
              onExit={() => {
                useView.getState().setRiding(false);
              }}
            />
          ) : (
            <div className={panels.timeline} data-panel data-dock>
              <Timeline plan={plan} journey={journey} onOpen={openCheckpoint} />
            </div>
          )}
          {checkpoint &&
            createPortal(<CheckpointCard checkpoint={checkpoint} plan={plan} />, popup)}
        </>
      )}
    </div>
  );
}

/** Keeps the map library's controls above the dock, which grows and shrinks with its chart. */
function useControlsAbove(wrap: RefObject<HTMLElement | null>, dock: string): void {
  useEffect(() => {
    const area = wrap.current;
    if (!area) return;
    const measure = () => {
      const top = area.querySelector(dock)?.getBoundingClientRect().top;
      const above = top === undefined ? 0 : area.getBoundingClientRect().bottom - top;
      area.style.setProperty('--above', `${above}px`);
    };
    const sizes = new ResizeObserver(measure);
    // The dock itself comes and goes, so look again whenever anything on the map does.
    const changes = new MutationObserver(() => {
      sizes.disconnect();
      sizes.observe(area);
      const element = area.querySelector(dock);
      if (element) sizes.observe(element);
      measure();
    });
    changes.observe(area, { childList: true });
    return () => {
      changes.disconnect();
      sizes.disconnect();
    };
  }, [wrap, dock]);
}
