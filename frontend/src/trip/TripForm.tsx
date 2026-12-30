import { ArrowUpDown, LocateFixed } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { fetchPlaceAt } from '../api/queries';
import { formatZone } from '../lib/format';
import { LoadField } from './LoadField';
import { PlaceInput, type PlaceInputHandle } from './PlaceInput';
import styles from './TripForm.module.css';
import {
  checkDraft,
  INTERVALS,
  MAX_DAYS_AHEAD,
  nextDeparture,
  toLocalTime,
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
}

export function TripForm({
  draft,
  onChange,
  onSubmit,
  serverErrors,
  isPlanning,
  submitLabel,
}: Props) {
  const id = useId();
  const from = useRef<PlaceInputHandle>(null);
  const to = useRef<PlaceInputHandle>(null);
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
          ...checkDraft(draft),
        }
      : {};

  /** Someone who types fast gets here before their places are found, so this waits for them. */
  const submit = async () => {
    setWasSubmitted(true);
    setIsFindingPlaces(true);
    const [origin = null, destination = null] = await Promise.all([
      from.current?.settle(),
      to.current?.settle(),
    ]);
    setIsFindingPlaces(false);
    const trip = toRequest({ ...draft, origin, destination });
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
            onChange({ origin });
          }}
          error={errors.origin}
          action={
            <LocateButton
              onLocate={(origin) => {
                onChange({ origin });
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
            onChange({ origin: draft.destination, destination: draft.origin });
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
              onChange({ departure: event.target.value });
            }}
          />
          <button
            type="button"
            className={styles.now}
            onClick={() => {
              onChange({ departure: nextDeparture(originZone) });
            }}
          >
            Now
          </button>
        </div>
        <p className={errors.departure ? styles.error : styles.hint} id={`${id}-departure-note`}>
          {errors.departure ?? describeZone(draft)}
        </p>
      </div>

      <LoadField
        value={draft.loadLb}
        onChange={(loadLb) => {
          onChange({ loadLb });
        }}
        error={errors.loadLb}
      />

      <fieldset className={styles.interval}>
        <legend className={styles.label}>Check the weather every</legend>
        <div className={styles.segments}>
          {INTERVALS.map((miles) => (
            <label key={miles}>
              <input
                type="radio"
                name={`${id}-interval`}
                checked={draft.intervalMiles === miles}
                onChange={() => {
                  onChange({ intervalMiles: miles });
                }}
              />
              <span>{miles} miles</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className={styles.options}>
        <Option
          title="Include required rest"
          detail="30 minutes after 8 hours of driving, 10 hours after 11"
          checked={draft.restBreaks}
          onChange={(restBreaks) => {
            onChange({ restBreaks });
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

      <button type="submit" className={styles.submit} disabled={isPlanning || isFindingPlaces}>
        {isPlanning || isFindingPlaces ? 'Planning…' : submitLabel}
      </button>
    </form>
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

function LocateButton({ onLocate }: { onLocate: (place: TripDraft['origin']) => void }) {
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
