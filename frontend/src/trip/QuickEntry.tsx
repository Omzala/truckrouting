import { ArrowRight } from 'lucide-react';
import { useId, useState, type Ref } from 'react';

import { useBestMatch } from '../api/queries';
import { formatDayClock, formatNumber } from '../lib/format';
import { departureTime, parseTrip, type TypedTrip } from './parseTrip';
import styles from './QuickEntry.module.css';
import { emptyDraft, toRequest, type TripRequest } from './tripRequest';
import { fromLocalTime, nextQuarterHour } from '../lib/localTime';

interface Props {
  ref?: Ref<HTMLInputElement>;
  onPlan: (trip: TripRequest) => void;
}

/** A whole trip in one line, the way a driver would say it. Shows what it understood while typing. */
export function QuickEntry({ ref, onPlan }: Props) {
  const id = useId();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const findBestMatch = useBestMatch();
  const typed = parseTrip(text);

  const plan = async () => {
    if (!typed.from || !typed.to) {
      setProblem('Type where from and where to, like “Chicago to Denver”.');
      return;
    }
    setIsSearching(true);
    const [origin, destination] = await Promise.all(
      [typed.from, typed.to].map((place) => findBestMatch(place).catch(() => undefined)),
    );
    setIsSearching(false);
    if (!origin || !destination) {
      setProblem(`I can’t find “${origin ? typed.to : typed.from}”. Try adding the state.`);
      return;
    }
    const trip = toRequest({
      ...emptyDraft(),
      origin,
      destination,
      departure: typed.departure
        ? departureTime(typed.departure, origin.timezone)
        : nextQuarterHour(origin.timezone),
      ...(typed.loadLb === null ? {} : { loadLb: typed.loadLb }),
    });
    if (trip) onPlan(trip);
    else setProblem('That load is more than a truck may carry.');
  };

  return (
    <form
      className={styles.quick}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void plan();
      }}
    >
      <label className="visually-hidden" htmlFor={id}>
        Your trip in one line
      </label>
      <div className={styles.box}>
        <input
          ref={ref}
          id={id}
          type="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={160}
          placeholder="Chicago to Denver tomorrow 6am, 42k"
          value={text}
          aria-describedby={`${id}-understood`}
          onChange={(event) => {
            setText(event.target.value);
            setProblem(null);
          }}
        />
        <button type="submit" aria-label="Plan this trip" disabled={isSearching}>
          <ArrowRight size={20} aria-hidden="true" />
        </button>
      </div>
      <p className={styles.understood} id={`${id}-understood`} aria-live="polite">
        {problem ? (
          <strong className={styles.problem}>{problem}</strong>
        ) : text.trim() === '' ? (
          'Say it in one line, or fill in the form below.'
        ) : (
          <Understood typed={typed} />
        )}
      </p>
    </form>
  );
}

function Understood({ typed }: { typed: TypedTrip }) {
  const { from, to, departure, loadLb } = typed;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const leaves = departure && fromLocalTime(departureTime(departure, zone), zone);
  const parts = [
    { name: 'From', value: from },
    { name: 'To', value: to },
    { name: 'Leaves', value: leaves ? formatDayClock(leaves, zone) : 'now' },
    { name: 'Load', value: `${formatNumber(loadLb ?? emptyDraft().loadLb)} lb` },
  ];
  return parts.map(({ name, value }) => (
    <span key={name} className={styles.part} data-missing={value === null || undefined}>
      {name} <b>{value ?? '?'}</b>
    </span>
  ));
}
