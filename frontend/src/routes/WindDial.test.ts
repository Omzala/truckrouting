import { expect, test } from 'vitest';

import { describeSide } from './WindDial';

test.each([
  [0, 'Headwind'],
  [330, 'Headwind'],
  [90, 'From the right'],
  [149, 'From the right'],
  [180, 'Tailwind'],
  [211, 'From the left'],
  [270, 'From the left'],
])('wind at %i° from straight ahead is "%s"', (angle, side) => {
  expect(describeSide(angle)).toBe(side);
});
