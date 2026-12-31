/** What the driver is looking at. Everything here is a choice they made on screen. */

import { create } from 'zustand';

export type Theme = 'light' | 'dark';
export type HeatmapLayer = 'risk' | 'wind' | 'rain' | 'snow' | 'off';
export type ResultTab = 'routes' | 'road' | 'checkpoints';

interface View {
  theme: Theme;
  heatmap: HeatmapLayer;
  tab: ResultTab;
  /** Null leaves it to the size of the window. */
  isChartOpen: boolean | null;
  /** The map follows the truck, and the panels make way. */
  isRiding: boolean;
  /** Null follows the recommendation, or the driver's own stop. */
  chosenRoute: string | null;
  /** Index of the checkpoint under the pointer, on the map, in the list or on the chart. */
  hovered: number | null;
  /** Index of the checkpoint that was opened. It stays open while the pointer moves away. */
  opened: number | null;
  setTheme: (theme: Theme) => void;
  setHeatmap: (layer: HeatmapLayer) => void;
  setTab: (tab: ResultTab) => void;
  setChartOpen: (isOpen: boolean) => void;
  setRiding: (isRiding: boolean) => void;
  chooseRoute: (id: string | null) => void;
  hover: (checkpoint: number | null) => void;
  open: (checkpoint: number | null) => void;
}

const THEME_KEY = 'haulcast.theme';
/** The chart needs some height that a small laptop would rather give to the map. */
export const ROOM_FOR_CHART = '(min-width: 1181px) and (min-height: 760px)';

export const useView = create<View>()((set) => ({
  theme: initialTheme(),
  heatmap: 'risk',
  tab: 'routes',
  isChartOpen: null,
  isRiding: false,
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
  setTab: (tab) => {
    set({ tab });
  },
  setChartOpen: (isChartOpen) => {
    set({ isChartOpen });
  },
  setRiding: (isRiding) => {
    set({ isRiding, hovered: null, opened: null });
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
