import { ArrowUpDown, LocateFixed } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';

import { fetchPlaceAt } from '../api/queries';
import type { Place } from '../api/types';
import { formatZone } from '../lib/format';
import { nextQuarterHour, toLocalTime } from '../lib/localTime';
import { LoadField } from './LoadField';
import { PlaceInput, type PlaceInputHandle } from './PlaceInput';
import styles from './TripForm.module.css';
import {
  checkDraft,
  HEIGHTS,
  INTERVALS,
  MAX_DAYS_AHEAD,
  MAX_DRIVEN_HOURS,
  toRequest,
  type DraftErrors,
  type TripDraft,
  type TripRequest,
} from './tripRequest';

interface Props {
  draft: TripDraft;
  onChange: (change: Partial<TripDraft>) => void;
  onSubmit: (trip: TripRequest) => void;
  /** Problems the server found, shown until the form is changed. */
  serverErrors: Record<string, string>;
  isPlanning: boolean;
  submitLabel: string;
  /** How the planning is going. Stands by the button, which never scrolls out of sight. */
  status: ReactNode;
}

export function TripForm({
  draft,
  onChange,
  onSubmit,
  serverErrors,
  isPlanning,
  submitLabel,
  status,
}: Props) {
  const id = useId();
  const from = useRef<PlaceInputHandle>(null);
  const to = useRef<PlaceInputHandle>(null);
  /** False until a time is picked. A trip that is opened again has one. */
  const [hasChosenTime, setHasChosenTime] = useState(draft.origin !== null);
  const [wasSubmitted, setWasSubmitted] = useState(false);
  const [isFindingPlaces, setIsFindingPlaces] = useState(false);
  const [openedAt] = useState(() => new Date());
  const errors: DraftErrors =
    wasSubmitted && !isFindingPlaces
      ? {
          origin: serverErrors.origin,
          destination: serverErrors.destination,
          departure: serverErrors.departure,
          loadLb: serverErrors.load_lb,
          heightFt: serverErrors.height_ft,
          drivenHours: serverErrors.driven_hours,
          ...checkDraft(draft),
        }
      : {};

  /**
   * Until a time is picked, the trip leaves as soon as possible by the clock where it starts. The
   * driver's own clock can be hours behind that, which would be a time that has already passed.
   */
  const startingAt = (origin: Place | null): Partial<TripDraft> =>
    origin && !hasChosenTime ? { origin, departure: nextQuarterHour(origin.timezone) } : { origin };

  /** Someone who types fast gets here before their places are found, so this waits for them. */
  const submit = async () => {
    setWasSubmitted(true);
    setIsFindingPlaces(true);
    const [origin = null, destination = null] = await Promise.all([
      from.current?.settle(),
      to.current?.settle(),
    ]);
    setIsFindingPlaces(false);
    // A stop was planned for the old answers, and a new storm belongs to the new trip.
    const fresh = { stop: null, drillDeparture: null };
    const trip = toRequest({ ...draft, ...startingAt(origin), destination, ...fresh });
    if (trip) onSubmit(trip);
  };

  const originZone = draft.origin?.timezone;
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      noValidate
    >
      <div className={styles.places}>
        <PlaceInput
          ref={from}
          label="From"
          placeholder="Town, address or truck stop"
          value={draft.origin}
          onChange={(origin) => {
            onChange(startingAt(origin));
          }}
          error={errors.origin}
          action={
            <LocateButton
              onLocate={(origin) => {
                onChange(startingAt(origin));
              }}
            />
          }
        />
        <PlaceInput
          ref={to}
          label="To"
          placeholder="Town, address or truck stop"
          value={draft.destination}
          onChange={(destination) => {
            onChange({ destination });
          }}
          error={errors.destination}
        />
        <button
          type="button"
          className={styles.swap}
          aria-label="Swap start and destination"
          onClick={() => {
            onChange({ ...startingAt(draft.destination), destination: draft.origin });
          }}
        >
          <ArrowUpDown size={17} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${id}-departure`}>
          Departure
        </label>
        <div className={styles.departure}>
          <input
            id={`${id}-departure`}
            className={styles.input}
            type="datetime-local"
            value={draft.departure}
            min={toLocalTime(openedAt, originZone)}
            max={toLocalTime(addDays(openedAt, MAX_DAYS_AHEAD), originZone)}
            aria-invalid={errors.departure ? true : undefined}
            aria-describedby={`${id}-departure-note`}
            onChange={(event) => {
              setHasChosenTime(true);
              onChange({ departure: event.target.value });
            }}
          />
          <button
            type="button"
            className={styles.now}
            onClick={() => {
              setHasChosenTime(false);
              onChange({ departure: nextQuarterHour(originZone) });
            }}
          >
            Now
          </button>
        </div>
        <p className={errors.departure ? styles.error : styles.hint} id={`${id}-departure-note`}>
          {errors.departure ?? describeZone(draft)}
        </p>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor={`${id}-deliver`}>
          Deliver by <span className={styles.optional}>if you have an appointment</span>
        </label>
        <div className={styles.departure}>
          <input
            id={`${id}-deliver`}
            className={styles.input}
            type="datetime-local"
            value={draft.deliverBy ?? ''}
            min={draft.departure}
            aria-invalid={errors.deliverBy ? true : undefined}
            aria-describedby={`${id}-deliver-note`}
            onChange={(event) => {
              onChange({ deliverBy: event.target.value || null });
            }}
          />
          {draft.deliverBy !== null && (
            <button
              type="button"
              className={styles.now}
              onClick={() => {
                onChange({ deliverBy: null });
              }}
            >
              Clear
            </button>
          )}
        </div>
        <p className={errors.deliverBy ? styles.error : styles.hint} id={`${id}-deliver-note`}>
          {errors.deliverBy ??
            `Local time ${draft.destination ? `in ${draft.destination.label}` : 'where you deliver'}`}
        </p>
      </div>

      <LoadField
        value={draft.loadLb}
        onChange={(loadLb) => {
          onChange({ loadLb });
        }}
        error={errors.loadLb}
      />

      <Segments
        legend="Check the weather every"
        name={`${id}-interval`}
        choices={INTERVALS.map((miles) => ({ value: miles, label: `${miles} miles` }))}
        value={draft.intervalMiles}
        onChange={(intervalMiles) => {
          onChange({ intervalMiles });
        }}
      />
      <Segments
        legend="Trailer height"
        name={`${id}-height`}
        choices={HEIGHTS.map(({ feet, label }) => ({ value: feet, label }))}
        value={draft.heightFt}
        onChange={(heightFt) => {
          onChange({ heightFt });
        }}
      />

      <div className={styles.options}>
        <Option
          title="Include required rest"
          detail="30 minutes after 8 hours of driving, 10 hours after 11"
          checked={draft.restBreaks}
          onChange={(restBreaks) => {
            onChange({ restBreaks });
          }}
        />
        {draft.restBreaks && (
          <label className={styles.hours}>
            <span>
              Driven since your last 10 hours off
              {errors.drivenHours && <small className={styles.error}>{errors.drivenHours}</small>}
            </span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={MAX_DRIVEN_HOURS}
              step={0.5}
              defaultValue={draft.drivenHours}
              aria-invalid={errors.drivenHours ? true : undefined}
              onChange={(event) => {
                // An empty field is a rested driver, and not a mistake.
                onChange({ drivenHours: Number(event.target.value), waitedHours: 0 });
              }}
            />
            h
          </label>
        )}
        <Option
          title="Hazardous materials"
          detail="Keeps you off roads and tunnels that ban placarded loads"
          checked={draft.hazmat}
          onChange={(hazmat) => {
            onChange({ hazmat });
          }}
        />
        <Option
          title="Simulate a winter storm"
          detail="Replaces the forecast, to see how the rules react"
          checked={draft.stormDrill}
          onChange={(stormDrill) => {
            onChange({ stormDrill });
          }}
        />
      </div>

      <div className={styles.footer}>
        {status}
        <button type="submit" className={styles.submit} disabled={isPlanning || isFindingPlaces}>
          {isPlanning || isFindingPlaces ? 'Planning…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

function Segments<T extends number>({
  legend,
  name,
  choices,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  choices: { value: T; label: string }[];
  value: number;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className={styles.interval}>
      <legend className={styles.label}>{legend}</legend>
      <div className={styles.segments}>
        {choices.map((choice) => (
          <label key={choice.value}>
            <input
              type="radio"
              name={name}
              checked={choice.value === value}
              onChange={() => {
                onChange(choice.value);
              }}
            />
            <span>{choice.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Option({
  title,
  detail,
  checked,
  onChange,
}: {
  title: string;
  detail: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={styles.option}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      <span>
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
    </label>
  );
}

function LocateButton({ onLocate }: { onLocate: (place: Place | null) => void }) {
  const [status, setStatus] = useState<'idle' | 'locating' | 'failed'>('idle');

  const locate = () => {
    setStatus('locating');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        fetchPlaceAt(coords.latitude, coords.longitude)
          .then((place) => {
            onLocate(place ?? null);
            setStatus(place ? 'idle' : 'failed');
          })
          .catch(() => {
            setStatus('failed');
          });
      },
      () => {
        setStatus('failed');
      },
      { timeout: 10_000, maximumAge: 300_000 },
    );
  };

  const label = status === 'failed' ? 'Location not available. Try again' : 'Use my location';
  return (
    <button
      type="button"
      className={styles.locate}
      data-status={status}
      aria-label={label}
      title={label}
      onClick={locate}
    >
      <LocateFixed size={18} aria-hidden="true" />
    </button>
  );
}

const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);

function describeZone({ origin, departure }: TripDraft): string {
  if (!origin) return 'Local time where the trip starts';
  // The date decides between standard and daylight time.
  const zone = departure && ` (${formatZone(departure, origin.timezone)})`;
  return `Local time in ${origin.label}${zone}`;
}
