import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import 'maplibre-gl/dist/maplibre-gl.css';

import { useCorridor } from '../api/queries';
import type { Place, Route, RoutePreview, TripPlan } from '../api/types';
import { decodePolyline } from '../lib/geo';
import type { Journey } from '../lib/journey';
import { CheckpointCard } from '../routes/CheckpointCard';
import { useShownCheckpoint, useView } from '../state/view';
import { clock } from '../timeline/clock';
import { Timeline } from '../timeline/Timeline';
import { drawCorridorMask } from './heatmap/corridorMask';
import { buildField } from './heatmap/field';
import { MapLegend, type CursorListener } from './MapLegend';
import styles from './map.module.css';
import panels from './TripMap.module.css';
import { TripMapController } from './TripMapController';

interface Props {
  origin: Place | null;
  destination: Place | null;
  plan: TripPlan | undefined;
  /** Routes whose weather is still being checked. */
  preview: RoutePreview[] | undefined;
  journeys: Journey[];
  selectedId: string;
  onOpenCheckpoint: (route: Route, index: number) => void;
}

/** The map with everything on it. Hands each change to the controller, which draws it. */
export default function TripMap({
  origin,
  destination,
  plan,
  preview,
  journeys,
  selectedId,
  onOpenCheckpoint,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const cursorListeners = useRef(new Set<CursorListener>());
  const [controller, setController] = useState<TripMapController | null>(null);
  const [popup] = useState(() => document.createElement('div'));

  const theme = useView((view) => view.theme);
  const shown = useView((view) => view.heatmap);
  const pointed = useShownCheckpoint();
  const opened = useView((view) => view.opened);

  const journey = journeys.find(({ route }) => route.id === selectedId);
  const openRef = useRef<(index: number) => void>(() => undefined);
  useEffect(() => {
    openRef.current = (index) => {
      if (journey) onOpenCheckpoint(journey.route, index);
    };
  }, [journey, onOpenCheckpoint]);

  useEffect(() => {
    if (!container.current) return;
    const { chooseRoute, hover, open } = useView.getState();
    const created = new TripMapController(container.current, useView.getState().theme, {
      onRouteClick: chooseRoute,
      onCheckpointHover: hover,
      onCheckpointClick: (index) => {
        openRef.current(index);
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

  const corridor = useCorridor(plan?.corridor_token);
  const heatmap = useMemo(() => {
    if (!corridor.data || !plan) return null;
    const field = buildField(corridor.data);
    const lines = journeys.map(({ points }) => points);
    const mask = drawCorridorMask(lines, corridor.data.grid.half_width_miles, field);
    return { field, mask, starts: plan.risk_starts };
  }, [corridor.data, journeys, plan]);
  useEffect(() => controller?.setHeatmap(heatmap), [controller, heatmap]);

  const watchCursor = useCallback((listener: CursorListener) => {
    const listeners = cursorListeners.current;
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);

  const checkpoint = pointed === null ? undefined : journey?.route.checkpoints[pointed];
  return (
    <div className={`${styles.wrap} ${plan ? panels.hasTimeline : ''}`}>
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
          <div className={panels.timeline} data-panel>
            <Timeline plan={plan} journey={journey} />
          </div>
          {checkpoint &&
            createPortal(<CheckpointCard checkpoint={checkpoint} plan={plan} />, popup)}
        </>
      )}
    </div>
  );
}
