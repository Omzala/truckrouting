import { ChartLine, MoonStar, Navigation, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';

import type { Checkpoint, TripPlan } from '../api/types';
import {
  describeWeather,
  formatDayClock,
  formatDuration,
  formatNumber,
  formatZone,
} from '../lib/format';
import { checkpointAt, timeBlocks, truckAt, type Journey } from '../lib/journey';
import { RISK_LABELS, RISK_LEVELS } from '../lib/risk';
import { NARROW, useMedia } from '../lib/useMedia';
import { ConditionIcon } from '../routes/ConditionIcon';
import { RiskChip } from '../routes/RiskChip';
import { ROOM_FOR_CHART, useView } from '../state/view';
import { clock, LAST_HOUR, useClockHour, useIsPlaying } from './clock';
import { RoadChart } from './RoadChart';
import styles from './Timeline.module.css';

const HOUR = 3600;
const TICKS = [0, 6, 12, 18, 24, 30, 36, 42, 48];
const LAST_SECOND = LAST_HOUR * HOUR;

interface Props {
  plan: TripPlan;
  journey: Journey;
  onOpen: (checkpoint: number) => void;
}

/** The 0 to 48 hour forecast slider. Its track shows what the truck meets, hour by hour. */
export function Timeline({ plan, journey, onOpen }: Props) {
  const isPlaying = useIsPlaying();
  const isNarrow = useMedia(NARROW); // then the chart is with the checkpoints, not on the map
  const hasRoom = useMedia(ROOM_FOR_CHART);
  const isChartOpen = useView((view) => view.isChartOpen ?? hasRoom) && !isNarrow;
  const { setChartOpen, setRiding, hover } = useView.getState();
  return (
    <section className={styles.timeline} aria-label="Forecast over time">
      <button
        type="button"
        className={styles.play}
        aria-label={isPlaying ? 'Pause' : 'Play the next 48 hours'}
        onClick={() => {
          if (isPlaying) clock.pause();
          else {
            useView.getState().open(null); // its card would cover the weather that is about to move
            clock.play();
          }
        }}
      >
        {isPlaying ? <Pause size={22} /> : <Play size={22} />}
      </button>
      <Readout plan={plan} journey={journey} />
      <div className={styles.tools}>
        {!isNarrow && (
          <button
            type="button"
            aria-expanded={isChartOpen}
            aria-label={isChartOpen ? 'Hide the forecast chart' : 'Show the forecast chart'}
            title="Forecast chart (C)"
            onClick={() => {
              setChartOpen(!isChartOpen);
            }}
          >
            <ChartLine size={19} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className={styles.ride}
          aria-label="Ride along"
          title="Follow the truck (R)"
          onClick={() => {
            setRiding(true);
          }}
        >
          <Navigation size={16} aria-hidden="true" />
          <span>Ride along</span>
        </button>
      </div>
      <Track plan={plan} journey={journey} />
      {isChartOpen && (
        <div className={styles.chart}>
          <RoadChart plan={plan} journey={journey} onPoint={hover} onOpen={onOpen} />
        </div>
      )}
    </section>
  );
}

export function Readout({ plan, journey }: { plan: TripPlan; journey: Journey }) {
  const hour = useClockHour();
  const wholeMinutes = Math.floor(hour * 60 + 1e-6); // clocks never round up
  const now = new Date(Date.parse(plan.departure) + hour * HOUR * 1000);
  const truck = truckAt(journey, hour * HOUR);
  const checkpoint = checkpointAt(journey.route, truck.mile);
  const near = checkpoint?.near ?? 'open road';
  const zone = checkpoint?.timezone ?? plan.origin_timezone;

  return (
    <div className={styles.readout}>
      <p className={styles.time}>
        <strong>
          {formatDayClock(now, zone)} {formatZone(now, zone)}
        </strong>{' '}
        <span>{wholeMinutes === 0 ? 'Departure' : `+${formatDuration(wholeMinutes * 60)}`}</span>
      </p>
      {checkpoint && (
        <p className={styles.truck}>
          <span>
            {truck.state === 'arrived' && `Arrived in ${near}`}
            {truck.state === 'resting' && `Resting around ${near}`}
            {truck.state === 'driving' && `Near ${near}, mile ${formatNumber(truck.mile)}`}
          </span>
          {truck.state === 'driving' && (
            <>
              {worstFirst(checkpoint).map(({ kind, text }) => (
                <span key={kind} className={styles.reading}>
                  <ConditionIcon kind={kind} /> {text}
                </span>
              ))}
              <RiskChip level={checkpoint.risk.level} />
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** What the weather is like there, starting with what makes it dangerous. */
const worstFirst = ({ weather, risk }: Checkpoint) =>
  describeWeather(weather).sort(
    (a, b) => RISK_LEVELS.indexOf(risk[b.kind]) - RISK_LEVELS.indexOf(risk[a.kind]),
  );

export function Track({ plan, journey }: { plan: TripPlan; journey: Journey }) {
  const input = useRef<HTMLInputElement>(null);
  const blocks = useMemo(() => timeBlocks(journey), [journey]);

  useEffect(
    () =>
      clock.subscribe((hour) => {
        const slider = input.current;
        if (!slider) return;
        slider.value = String(hour);
        const moment = new Date(Date.parse(plan.departure) + hour * HOUR * 1000);
        slider.setAttribute('aria-valuetext', formatDayClock(moment, plan.origin_timezone));
      }),
    [plan],
  );

  return (
    <div className={styles.track}>
      <div className={styles.sky} aria-hidden="true">
        {journey.route.nights
          .filter(({ from_seconds }) => from_seconds < LAST_SECOND)
          .map(({ from_seconds: from, to_seconds: end }) => {
            const to = Math.min(end, LAST_SECOND);
            const moon = moonHour(from, to);
            return (
              <span key={from} style={{ left: percent(from), width: percent(to - from) }}>
                {moon !== null && (
                  <MoonStar
                    size={13}
                    style={{
                      left: `${((moon * HOUR - from) / (to - from)) * 100}%`,
                    }}
                  />
                )}
              </span>
            );
          })}
      </div>
      <div className={styles.lane} aria-hidden="true">
        {blocks
          .filter(({ from }) => from < LAST_SECOND)
          .map((block) => (
            <span
              key={block.from}
              className={block.kind === 'resting' ? styles.rest : styles.drive}
              data-level={block.kind === 'driving' ? block.level : undefined}
              title={block.kind === 'driving' ? RISK_LABELS[block.level] : 'Rest'}
              style={{
                left: percent(block.from),
                width: `calc(${percent(Math.min(block.to, LAST_SECOND) - block.from)} - 1px)`,
              }}
            />
          ))}
      </div>
      <input
        ref={input}
        type="range"
        className={styles.slider}
        aria-label="Hours after departure"
        min={0}
        max={LAST_HOUR}
        step={0.05}
        defaultValue={clock.hour}
        onPointerDown={() => {
          clock.pause();
        }}
        onKeyDown={(event) => {
          // One step of the slider is three minutes. From the keyboard, move by the hour.
          const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
          if (!step) return;
          event.preventDefault();
          clock.set(Math.round(clock.hour) + step);
        }}
        onInput={(event) => {
          clock.set(event.currentTarget.valueAsNumber);
        }}
      />
      <div className={styles.ticks} aria-hidden="true">
        {TICKS.map((hour) => (
          <span key={hour} style={{ left: percent(hour * HOUR) }}>
            {hour === LAST_HOUR ? `${hour} h` : hour}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Where the moon stands in a night: between two of the hours under the track, near its middle. */
function moonHour(from: number, to: number): number | null {
  const middle = (from + to) / 2 / HOUR;
  const hour = Math.round((middle - 3) / 6) * 6 + 3;
  return hour * HOUR > from && hour * HOUR < to ? hour : null;
}

const percent = (seconds: number) => `${(seconds / LAST_SECOND) * 100}%`;
