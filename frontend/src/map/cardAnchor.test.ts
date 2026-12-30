import { describe, expect, test } from 'vitest';

import type { Box } from './callouts';
import { cardAnchor, cardBox } from './cardAnchor';

const CARD = { width: 270, height: 215 };
const LEGEND: Box = { left: 640, right: 988, top: 14, bottom: 143 };
const TIMELINE: Box = { left: 14, right: 986, top: 546, bottom: 646 };
const MAP = { width: 1000, height: 660, panels: [LEGEND, TIMELINE] };

const isApart = (a: Box, b: Box) =>
  a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

describe('the card of a checkpoint', () => {
  test('stands above it where there is room', () => {
    expect(cardAnchor({ x: 300, y: 300 }, CARD, MAP)).toBe('bottom');
  });

  test.each([
    { where: 'under the legend', point: { x: 800, y: 290 }, anchor: 'top' },
    { where: 'beside the legend', point: { x: 630, y: 290 }, anchor: 'bottom-right' },
    {
      where: 'between the legend and the timeline',
      point: { x: 600, y: 345 },
      anchor: 'bottom-right',
    },
    { where: 'by the left edge', point: { x: 40, y: 300 }, anchor: 'bottom-left' },
    { where: 'by the top edge', point: { x: 300, y: 60 }, anchor: 'top' },
  ])('turns to $anchor $where', ({ point, anchor }) => {
    expect(cardAnchor(point, CARD, MAP)).toBe(anchor);
  });

  test('is never hidden while there is a free side', () => {
    for (let x = 20; x < MAP.width; x += 20) {
      for (let y = 180; y < 440; y += 10) {
        const box = cardBox(cardAnchor({ x, y }, CARD, MAP), { x, y }, CARD);
        expect(
          MAP.panels.every((panel) => isApart(box, panel)),
          `at ${x}, ${y}`,
        ).toBe(true);
        expect(box.left >= 0 && box.right <= MAP.width && box.top >= 0, `at ${x}, ${y}`).toBe(true);
      }
    }
  });

  test('shows as much as possible where no side is free', () => {
    const panels = [{ left: 0, right: 1000, top: 0, bottom: 100 }];
    const crowded = { width: 1000, height: 330, panels };
    expect(cardAnchor({ x: 500, y: 150 }, CARD, crowded)).toBe('top');
    expect(cardAnchor({ x: 500, y: 230 }, CARD, crowded)).toBe('left');
  });
});
