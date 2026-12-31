import { expect, test } from 'vitest';

import { insetsOf } from './insets';

const MAP = { width: 1500, height: 800 };
const TRIP = { left: 14, right: 446, top: 14, bottom: 786 };
const BOARD = { left: 1100, right: 1486, top: 14, bottom: 786 };
const DOCK = { left: 460, right: 1486, top: 540, bottom: 786 };
const LEGEND = { left: 1138, right: 1486, top: 14, bottom: 143 };
const ZOOM = { left: 1450, right: 1486, top: 440, bottom: 512 };

test('panels along the sides take them away', () => {
  expect(insetsOf({ ...MAP, panels: [TRIP, DOCK, LEGEND, ZOOM] })).toEqual({
    top: 0,
    right: 0,
    bottom: 260,
    left: 446,
  });
  expect(insetsOf({ ...MAP, panels: [TRIP, BOARD] })).toMatchObject({ left: 446, right: 400 });
});

test('a panel that has moved out of the way takes nothing', () => {
  const gone = { ...TRIP, left: -460, right: -28 };
  expect(insetsOf({ ...MAP, panels: [gone] })).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
});

test('on a phone, the legend and the timeline span the map but only the timeline counts', () => {
  const panels = [
    { left: 8, right: 382, top: 8, bottom: 80 },
    { left: 8, right: 382, top: 330, bottom: 420 },
  ];
  expect(insetsOf({ width: 390, height: 430, panels })).toEqual({
    top: 0,
    right: 0,
    bottom: 100,
    left: 0,
  });
});
