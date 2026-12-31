import { useEffect, useRef } from 'react';

import { ROOM_FOR_CHART, useView } from './state/view';
import { clock } from './timeline/clock';

interface Targets {
  /** Ids of the planned routes, in the order of the number keys. Empty while there are none. */
  routes: string[];
  focusEntry: () => void;
}

/** What the rules window lists under "Keyboard". */
export const SHORTCUTS = [
  { keys: 'Space', does: 'Play or pause' },
  { keys: '1 2 3', does: 'Choose a route' },
  { keys: 'R', does: 'Ride along, or leave the ride' },
  { keys: 'C', does: 'Forecast chart' },
  { keys: '/', does: 'Type a trip' },
] as const;

/** Single keys for what is used most. They stay out of the way of typing and of buttons. */
export function useShortcuts(targets: Targets): void {
  const latest = useRef(targets);
  useEffect(() => {
    latest.current = targets;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isBusy(event)) return;
      const { routes, focusEntry } = latest.current;
      const view = useView.getState();
      const route = routes[Number(event.key) - 1];
      const key = event.key.toLowerCase();
      if (key === '/') focusEntry();
      else if (routes.length === 0) return;
      else if (route) view.chooseRoute(route);
      else if (key === ' ' && !view.isRiding) togglePlay();
      else if (key === 'r') view.setRiding(!view.isRiding);
      else if (key === 'escape' && view.isRiding) view.setRiding(false);
      else if (key === 'c')
        view.setChartOpen(!(view.isChartOpen ?? matchMedia(ROOM_FOR_CHART).matches));
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}

function togglePlay(): void {
  if (clock.isPlaying) clock.pause();
  else clock.play();
}

/** True while a key belongs to what has the focus: a field, a slider, an open window or a button. */
function isBusy({ target, key }: KeyboardEvent): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (document.querySelector('dialog[open]')) return true;
  if (target.closest('input, textarea, select')) return true;
  return (key === ' ' || key === 'Enter') && target.closest('button, a') !== null;
}
