import { expect, test } from 'vitest';

import type { RiskStarts } from '../api/types';
import { levelAt, riskIndex } from './risk';

const LIGHT: RiskStarts = [25, 35, 45, 55];
/** Over 40,000 lb, High never occurs: Severe starts where High would. */
const HEAVY: RiskStarts = [25, 35, 35, 45];

test.each([
  [0, LIGHT, 0, 'low'],
  [24.9, LIGHT, 0.996, 'low'],
  [25, LIGHT, 1, 'moderate'],
  [30, LIGHT, 1.5, 'moderate'],
  [35, LIGHT, 2, 'high'],
  [45, LIGHT, 3, 'severe'],
  [55, LIGHT, 4, 'no_travel'],
  [200, LIGHT, 4.99, 'no_travel'],
  [34.9, HEAVY, 1.99, 'moderate'],
  [35, HEAVY, 3, 'severe'],
  [45, HEAVY, 4, 'no_travel'],
] as const)('%f mph', (mph, starts, index, level) => {
  const result = riskIndex(mph, [...starts]);
  expect(result).toBeCloseTo(index, 5);
  expect(levelAt(result)).toBe(level);
});
