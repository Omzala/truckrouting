/**
 * The hour shown on the map, from 0 (departure) to 48.
 *
 * It changes on every frame while the slider moves, so it lives outside React. The map and the
 * slider listen to it directly and redraw only themselves. The one component that shows it as
 * text uses `useClockHour`, so nothing else on the page renders while the forecast plays.
 */

import { useSyncExternalStore } from 'react';

export const LAST_HOUR = 48;

/** Playing the full 48 hours takes 24 seconds. */
const HOURS_PER_SECOND = 2;

type Listener = (hour: number) => void;

let hour = 0;
let frame = 0;
const listeners = new Set<Listener>();
const playListeners = new Set<() => void>();

export const clock = {
  get hour() {
    return hour;
  },
  get isPlaying() {
    return frame !== 0;
  },

  /** Calls `listener` now and on every change. Returns a function that stops it. */
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    listener(hour);
    return () => listeners.delete(listener);
  },

  set(next: number) {
    hour = Math.min(LAST_HOUR, Math.max(0, next));
    listeners.forEach((listener) => {
      listener(hour);
    });
  },

  play() {
    if (frame) return;
    if (hour >= LAST_HOUR) clock.set(0);
    let last = performance.now();
    const step = (now: number) => {
      clock.set(hour + ((now - last) / 1000) * HOURS_PER_SECOND);
      last = now;
      if (hour < LAST_HOUR) frame = requestAnimationFrame(step);
      else clock.pause();
    };
    frame = requestAnimationFrame(step);
    notifyPlaying();
  },

  pause() {
    cancelAnimationFrame(frame);
    frame = 0;
    notifyPlaying();
  },
};

const notifyPlaying = () => {
  playListeners.forEach((listener) => {
    listener();
  });
};

/** The hour, down to the last whole minute, for showing as text. Clocks never round up. */
export function useClockHour(): number {
  return useSyncExternalStore(
    (onChange) => clock.subscribe(onChange),
    () => Math.floor(hour * 60 + 1e-6) / 60,
  );
}

export function useIsPlaying(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      playListeners.add(onChange);
      return () => playListeners.delete(onChange);
    },
    () => frame !== 0,
  );
}
