import { useRef, type KeyboardEvent } from 'react';

import styles from './Tabs.module.css';

export interface Tab<T extends string> {
  id: T;
  name: string;
  /** A number worth seeing before the tab is opened. */
  count?: number;
}

interface Props<T extends string> {
  tabs: Tab<T>[];
  selected: T;
  onSelect: (tab: T) => void;
}

export const panelId = (tab: string) => `panel-${tab}`;
export const tabId = (tab: string) => `tab-${tab}`;

/** Tabs that work from the keyboard: arrows move between them, as screen readers announce. */
export function Tabs<T extends string>({ tabs, selected, onSelect }: Props<T>) {
  const list = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = tabs.findIndex(({ id }) => id === selected);
    const next = tabs[(index + step + tabs.length) % tabs.length];
    if (!next) return;
    onSelect(next.id);
    list.current?.querySelector<HTMLElement>(`#${tabId(next.id)}`)?.focus();
  };

  return (
    <div className={styles.tabs} role="tablist" ref={list} onKeyDown={onKeyDown}>
      {tabs.map(({ id, name, count }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={tabId(id)}
          aria-controls={panelId(id)}
          aria-selected={id === selected}
          tabIndex={id === selected ? 0 : -1}
          onClick={() => {
            onSelect(id);
          }}
        >
          {name}
          {count !== undefined && count > 0 && <span className={styles.count}>{count}</span>}
        </button>
      ))}
    </div>
  );
}
