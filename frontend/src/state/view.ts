/** What the driver is looking at. Everything here is a choice they made on screen. */

import { create } from 'zustand';

export type Theme = 'light' | 'dark';
export type HeatmapLayer = 'risk' | 'wind' | 'rain' | 'snow' | 'off';

interface View {
  theme: Theme;
  heatmap: HeatmapLayer;
  /** Null follows the recommendation. */
  chosenRoute: string | null;
  /** Index of the checkpoint under the pointer, on the map or in the list. */
  hovered: number | null;
  /** Index of the checkpoint that was opened. It stays open while the pointer moves away. */
  opened: number | null;
  setTheme: (theme: Theme) => void;
  setHeatmap: (layer: HeatmapLayer) => void;
  chooseRoute: (id: string | null) => void;
  hover: (checkpoint: number | null) => void;
  open: (checkpoint: number | null) => void;
}

const THEME_KEY = 'haulcast.theme';

export const useView = create<View>()((set) => ({
  theme: initialTheme(),
  heatmap: 'risk',
  chosenRoute: null,
  hovered: null,
  opened: null,
  setTheme: (theme) => {
    localStorage.setItem(THEME_KEY, theme);
    set({ theme });
  },
  setHeatmap: (heatmap) => {
    set({ heatmap });
  },
  chooseRoute: (chosenRoute) => {
    set({ chosenRoute, hovered: null, opened: null });
  },
  hover: (hovered) => {
    set({ hovered });
  },
  open: (opened) => {
    set({ opened });
  },
}));

/** The checkpoint to show: the one under the pointer, or else the one that was opened. */
export const useShownCheckpoint = () => useView(({ hovered, opened }) => hovered ?? opened);

function initialTheme(): Theme {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
