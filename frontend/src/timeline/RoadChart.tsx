import { useEffect, useMemo, useRef, useState } from 'react';

import type { Checkpoint, TripPlan } from '../api/types';
import { formatNumber } from '../lib/format';
import { truckAt, type Journey } from '../lib/journey';
import { RISK_LABELS, RISK_LEVELS } from '../lib/risk';
import { useShownCheckpoint } from '../state/view';
import { areaPath, bands, linePath, mileTicks, nearestIndex, runs, yIn, type Lane } from './chart';
import { clock } from './clock';
import styles from './RoadChart.module.css';

const GUTTER = 92;
const RIGHT = 16;
const HEIGHT = 164;
const FLOOR = 144;
/** The moon that the timeline shows too, 24 units wide. */
const MOON =
  'M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401';

interface Props {
  plan: TripPlan;
  journey: Journey;
  onPoint: (checkpoint: number | null) => void;
  onOpen: (checkpoint: number) => void;
}

/**
 * The weather along the road, mile by mile, for when the truck is there. Three lanes that share the
 * road but not their scale: wind, rain or snow, and the height of the land.
 */
export function RoadChart({ plan, journey, onPoint, onOpen }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const pointed = useShownCheckpoint();
  const { route } = journey;
  const points = route.checkpoints;

  const chart = useMemo(() => {
    const room = Math.max(0, width - GUTTER - RIGHT);
    const xs = points.map(({ mile }) => GUTTER + (mile / route.miles) * room);
    return { xs, room, ...lanesOf(points) };
  }, [points, route.miles, width]);

  const { xs, room, wind, wet, land } = chart;
  const gusts = points.map(({ weather }) => weather.gust_mph ?? weather.wind_mph);
  const shown = pointed === null ? undefined : points[pointed];
  const pointAt = (clientX: number) => {
    const left = box.current?.getBoundingClientRect().left ?? 0;
    return nearestIndex(xs, clientX - left);
  };

  return (
    <div className={styles.chart} ref={box}>
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`Wind, rain, snow and elevation along route ${route.id}. The checkpoint list has every number.`}
          onPointerMove={({ clientX, pointerType }) => {
            if (pointerType === 'mouse') onPoint(pointAt(clientX));
          }}
          onPointerLeave={() => {
            onPoint(null);
          }}
          onClick={({ clientX }) => {
            onOpen(pointAt(clientX));
          }}
        >
          {runs(points, xs, ({ is_dark }) => is_dark).map(([from, to]) => (
            <g key={from}>
              <rect className={styles.night} x={from} width={to - from} height={FLOOR} rx={5} />
              {to - from > 30 && from < GUTTER + room - 120 && (
                <path
                  className={styles.moon}
                  d={MOON}
                  transform={`translate(${from + 6} 6) scale(0.55)`}
                />
              )}
            </g>
          ))}

          {land && (
            <path
              className={styles.land}
              d={areaPath(
                xs,
                points.map(({ elevation_ft }) => yIn(land, elevation_ft ?? land.least)),
                FLOOR,
              )}
            />
          )}

          <Limits plan={plan} wind={wind} from={GUTTER} to={GUTTER + room} />
          <path
            className={styles.gust}
            d={areaPath(
              xs,
              gusts.map((mph) => yIn(wind, mph)),
              wind.bottom,
            )}
          />
          <path
            className={styles.wind}
            d={linePath(
              xs,
              points.map(({ weather }) => yIn(wind, weather.wind_mph)),
            )}
          />

          {bands(xs).map(([from, to], i) => (
            <Falling
              key={from}
              point={points[i]}
              lane={wet}
              x={from + 0.5}
              width={Math.max(1, to - from - 1)}
            />
          ))}

          {route.rests
            .filter(({ kind }) => kind !== 'break')
            .map(({ mile }) => (
              <line
                key={mile}
                className={styles.rest}
                x1={GUTTER + (mile / route.miles) * room}
                x2={GUTTER + (mile / route.miles) * room}
                y2={FLOOR}
              />
            ))}

          {mileTicks(route.miles, room).map((mile) => (
            <text
              key={mile}
              className={styles.tick}
              x={GUTTER + (mile / route.miles) * room}
              y={HEIGHT - 5}
            >
              {mile === 0 ? 'mile 0' : formatNumber(mile)}
            </text>
          ))}

          <Labels shown={shown} points={points} wind={wind} wet={wet} land={land} />
          {pointed !== null && shown && (
            <circle
              className={styles.dot}
              cx={xs[pointed]}
              cy={yIn(wind, shown.weather.wind_mph)}
              r={4.5}
            />
          )}
          <Truck journey={journey} room={room} />
        </svg>
      )}
    </div>
  );
}

function lanesOf(points: Checkpoint[]) {
  const gust = Math.max(...points.map(({ weather }) => weather.gust_mph ?? weather.wind_mph));
  const fall = Math.max(
    ...points.map(({ weather }) => Math.max(weather.rain_in_per_hr, weather.snow_in_per_hr)),
  );
  const heights = points.flatMap(({ elevation_ft }) => elevation_ft ?? []);
  // A simulated storm says nothing about the land. Then the other lanes share its place.
  const hasLand = heights.length > 0;
  const wind: Lane = {
    top: 8,
    bottom: hasLand ? 62 : 80,
    least: 0,
    most: Math.max(40, Math.ceil(gust / 10) * 10),
  };
  const wet: Lane = {
    top: hasLand ? 70 : 92,
    bottom: hasLand ? 98 : FLOOR - 4,
    least: 0,
    most: Math.max(0.5, fall),
  };
  const [low, high] = [Math.min(...heights), Math.max(...heights)];
  // Prairie should look like prairie, so the lane never stands for less than 2,000 feet.
  const land: Lane | null = hasLand
    ? { top: 106, bottom: FLOOR - 3, least: low, most: Math.max(high, low + 2000) }
    : null;
  return { wind, wet, land };
}

/** Where the wind becomes dangerous for this load. */
function Limits({
  plan,
  wind,
  from,
  to,
}: {
  plan: TripPlan;
  wind: Lane;
  from: number;
  to: number;
}) {
  const starts = plan.risk_starts.wind_mph;
  return starts.map((mph, i) => {
    // A heavy load can make two levels start at once. Then only the worse one happens.
    if (mph >= wind.most || mph === starts[i + 1]) return null;
    const level = RISK_LEVELS[i + 1];
    const y = yIn(wind, mph);
    return (
      <g key={level} className={styles.limit} data-level={level}>
        <line x1={from} x2={to} y1={y} y2={y} />
        {i > 0 && level && (
          // Next to each other, because the lines can be closer together than a line of text is tall.
          <text x={to - (i % 2) * 98} y={y - 3}>
            {RISK_LABELS[level]} from {mph}
          </text>
        )}
      </g>
    );
  });
}

function Falling({
  point,
  lane,
  x,
  width,
}: {
  point: Checkpoint | undefined;
  lane: Lane;
  x: number;
  width: number;
}) {
  if (!point) return null;
  const { rain_in_per_hr: rain, snow_in_per_hr: snow } = point.weather;
  const isSnow = snow > rain;
  const y = yIn(lane, Math.max(rain, snow));
  if (y >= lane.bottom) return null;
  return (
    <rect
      className={isSnow ? styles.snow : styles.rain}
      x={x}
      y={Math.min(y, lane.bottom - 2)}
      width={width}
      height={Math.max(2, lane.bottom - y)}
      rx={1.5}
    />
  );
}

/** What each lane is, and what it reads at the checkpoint under the pointer. */
function Labels({
  shown,
  points,
  wind,
  wet,
  land,
}: {
  shown: Checkpoint | undefined;
  points: Checkpoint[];
  wind: Lane;
  wet: Lane;
  land: Lane | null;
}) {
  /** The value at that checkpoint, or else the most there is on this route. */
  const read = (valueOf: (point: Checkpoint) => number) =>
    shown ? valueOf(shown) : Math.max(...points.map(valueOf));
  const upTo = shown ? '' : 'to ';
  const gust = read(({ weather }) => weather.gust_mph ?? 0);
  const hasSnow = points.some(({ weather }) => weather.snow_in_per_hr > 0);
  const hasRain = points.some(({ weather }) => weather.rain_in_per_hr > 0);
  const falling = hasSnow ? (hasRain ? 'Rain, snow' : 'Snow') : 'Rain';
  return (
    <g className={styles.labels}>
      <text y={wind.top + 12}>Wind</text>
      <text y={wind.top + 30} className={styles.value}>
        {upTo}
        {read(({ weather }) => weather.wind_mph).toFixed(0)} mph
      </text>
      {gust > 0 && <text y={wind.top + 45}>gusts {gust.toFixed(0)}</text>}
      <text y={wet.top + 9}>{falling}</text>
      <text y={wet.top + 26} className={styles.value}>
        {hasSnow || hasRain
          ? `${upTo}${read(({ weather }) => Math.max(weather.rain_in_per_hr, weather.snow_in_per_hr)).toFixed(2)} in/hr`
          : 'none'}
      </text>
      {land && (
        <>
          <text y={land.top + 9}>Elevation</text>
          <text y={land.top + 26} className={styles.value}>
            {upTo}
            {formatNumber(read(({ elevation_ft }) => elevation_ft ?? 0))} ft
          </text>
        </>
      )}
    </g>
  );
}

/** Follows the slider. Moved by hand, since it changes on every frame. */
function Truck({ journey, room }: { journey: Journey; room: number }) {
  const marker = useRef<SVGGElement>(null);
  useEffect(
    () =>
      clock.subscribe((hour) => {
        const { mile } = truckAt(journey, hour * 3600);
        const x = GUTTER + (mile / journey.route.miles) * room;
        marker.current?.setAttribute('transform', `translate(${x} 0)`);
      }),
    [journey, room],
  );
  return (
    <g ref={marker} className={styles.truck}>
      <line y1={2} y2={FLOOR} />
      <circle cy={FLOOR} r={5} />
    </g>
  );
}

function useWidth(box: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.round(entry?.contentRect.width ?? 0));
    });
    observer.observe(box.current);
    return () => {
      observer.disconnect();
    };
  }, [box]);
  return width;
}
