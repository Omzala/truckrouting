/** What a driver sets once and expects to find again. Kept in this browser and never sent. */

import { create } from 'zustand';

const KEY = 'haulcast.preferences';

/** What a loaded truck gets on the highway, and the US average price at the end of 2026 (EIA). */
const DEFAULTS = { milesPerGallon: 6.5, dieselPrice: 4.71 };

type Preferences = typeof DEFAULTS;

interface Store extends Preferences {
  set: (change: Partial<Preferences>) => void;
}

export const usePreferences = create<Store>()((set) => ({
  ...load(),
  set: (change) => {
    set((current) => {
      const { milesPerGallon, dieselPrice } = { ...current, ...change };
      localStorage.setItem(KEY, JSON.stringify({ milesPerGallon, dieselPrice }));
      return change;
    });
  },
}));

function load(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Preferences>;
    return {
      milesPerGallon: positive(saved.milesPerGallon) ?? DEFAULTS.milesPerGallon,
      dieselPrice: positive(saved.dieselPrice) ?? DEFAULTS.dieselPrice,
    };
  } catch {
    return DEFAULTS;
  }
}

const positive = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;

export const fuelCost = (miles: number, { milesPerGallon, dieselPrice }: Preferences) =>
  (miles / milesPerGallon) * dieselPrice;
