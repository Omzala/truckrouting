import { useSyncExternalStore } from 'react';

/** Where the map stands above the results instead of behind them. The stylesheets use the same. */
export const NARROW = '(max-width: 820px)';

/** Whether a media query matches, kept up to date. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = matchMedia(query);
      media.addEventListener('change', onChange);
      return () => {
        media.removeEventListener('change', onChange);
      };
    },
    () => matchMedia(query).matches,
  );
}
