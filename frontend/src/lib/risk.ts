import type { RiskStarts } from '../api/types';

/** From safest to most dangerous. */
export const RISK_LEVELS = ['low', 'moderate', 'high', 'severe', 'no_travel'] as const;

export type RiskLevel = (typeof RISK_LEVELS)[number];

export const RISK_LABELS: Record<RiskLevel, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  severe: 'Severe',
  no_travel: 'No travel',
};

export type RiskColors = Record<RiskLevel, string>;

/** The colours live in tokens.css. The map and the heatmap need them as values. */
export function readRiskColors(): RiskColors {
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    RISK_LEVELS.map((level) => [level, style.getPropertyValue(`--risk-${level}`).trim()]),
  ) as RiskColors;
}

/**
 * Places a reading on a continuous scale where whole numbers are the start of a risk level:
 * 1 is where Moderate starts, 1.5 is halfway to High, 4 is where No Travel starts.
 *
 * The heatmap's shader does the same sum on the GPU. This copy is for the number under the cursor.
 */
export function riskIndex(reading: number, starts: RiskStarts): number {
  const [moderate, high, severe, noTravel] = starts;
  if (reading >= noTravel) return Math.min(4 + (reading - noTravel) / noTravel, 4.99);
  if (reading >= severe) return 3 + (reading - severe) / (noTravel - severe);
  if (reading >= high) return 2 + (reading - high) / (severe - high);
  if (reading >= moderate) return 1 + (reading - moderate) / (high - moderate);
  return Math.max(0, reading / moderate);
}

export function levelAt(index: number): RiskLevel {
  return RISK_LEVELS[Math.min(4, Math.max(0, Math.floor(index)))] ?? 'low';
}
