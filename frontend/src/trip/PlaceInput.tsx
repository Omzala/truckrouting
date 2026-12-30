import {
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';

import { useBestMatch, usePlaceSearch } from '../api/queries';
import type { Place } from '../api/types';
import { useDebounced } from '../lib/useDebounced';
import styles from './PlaceInput.module.css';
import form from './TripForm.module.css';

export interface PlaceInputHandle {
  /** The chosen place, after waiting for one that is still being looked up. */
  settle: () => Promise<Place | null>;
}

interface Props {
  ref?: Ref<PlaceInputHandle>;
  label: string;
  placeholder: string;
  value: Place | null;
  onChange: (place: Place | null) => void;
  error?: string | undefined;
  /** An extra button at the end of the field. */
  action?: ReactNode;
}

/** A text field that suggests places while the driver types. Works fully from the keyboard. */
export function PlaceInput({ ref, label, placeholder, value, onChange, error, action }: Props) {
  const id = useId();
  /** Text that has not been matched to a place yet. Null shows the chosen place. */
  const [typed, setTyped] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(0);

  const findBestMatch = useBestMatch();
  const latest = useRef('');

  const text = typed ?? value?.label ?? '';
  const query = useDebounced(typed ?? '', 180);
  const search = usePlaceSearch(query);
  const matches = query.trim().length >= 2 ? (search.data ?? []) : [];
  const showsList = isOpen && typed !== null && query.trim().length >= 2;

  const choose = (place: Place) => {
    onChange(place);
    setTyped(null);
    setIsOpen(false);
  };

  /** Someone who types "Chicago" and moves on means the first suggestion, even if it is not in yet. */
  const settle = async () => {
    if (typed === null) return value;
    const suggested = query === typed ? matches[active] : undefined;
    const best = suggested ?? (await findBestMatch(typed).catch(() => undefined));
    if (!best || latest.current !== typed) return null; // no match, or they came back and typed on
    choose(best);
    return best;
  };
  useImperativeHandle(ref, () => ({ settle }));

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && typed !== null) {
      event.preventDefault(); // the next Enter submits the form
      void settle();
      return;
    }
    if (!showsList) return;
    const last = matches.length - 1;
    if (event.key === 'ArrowDown') setActive(active < last ? active + 1 : 0);
    else if (event.key === 'ArrowUp') setActive(active > 0 ? active - 1 : last);
    else if (event.key === 'Escape') setIsOpen(false);
    else return;
    event.preventDefault();
  };

  const onBlur = () => {
    setIsOpen(false);
    if (typed === '') setTyped(null);
    else void settle();
  };

  return (
    <div className={form.field}>
      <label className={form.label} htmlFor={id}>
        {label}
      </label>
      <div className={styles.box} data-invalid={error ? true : undefined}>
        <input
          id={id}
          className={styles.input}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          maxLength={120}
          placeholder={placeholder}
          value={text}
          aria-expanded={showsList}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={showsList && matches[active] ? `${id}-${active}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
          onChange={(event) => {
            latest.current = event.target.value;
            setTyped(event.target.value);
            setActive(0);
            setIsOpen(true);
            if (value) onChange(null);
          }}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        />
        {action}
      </div>
      {showsList && (
        <ul className={styles.list} id={`${id}-list`} role="listbox" aria-label={label}>
          {matches.map((place, i) => (
            <li
              key={`${place.label}/${place.detail}`}
              id={`${id}-${i}`}
              className={styles.option}
              role="option"
              aria-selected={i === active}
              onPointerEnter={() => {
                setActive(i);
              }}
              // Choosing on press keeps the field from losing focus first.
              onPointerDown={(event) => {
                event.preventDefault();
                choose(place);
              }}
            >
              <strong>{place.label}</strong>
              <span>{place.detail}</span>
            </li>
          ))}
          {matches.length === 0 && (
            <li className={styles.note} role="status">
              {noteFor(search.isError, search.isFetching || query !== typed)}
            </li>
          )}
        </ul>
      )}
      {error && (
        <p className={form.error} id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

function noteFor(isError: boolean, isSearching: boolean): string {
  if (isSearching) return 'Searching…';
  if (isError) return "Place search isn't answering. Try again in a moment.";
  return 'No place found. Try the town and state, like "Dallas, TX".';
}
