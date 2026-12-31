import { expect, test } from 'vitest';

import { nameRest } from './rest';

test.each([
  ['off_duty', 36_000, '10 hours off duty'],
  ['break', 1800, '30-minute break'],
  ['wait', 3600, 'Wait 1 hour'],
  ['wait', 10_800, 'Wait 3 hours'],
] as const)('a %s of %i seconds is "%s"', (kind, seconds, name) => {
  expect(nameRest({ kind, seconds })).toBe(name);
});
