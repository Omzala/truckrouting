/** Picks the side of a checkpoint on which its weather card can be read. */

import type { PositionAnchor } from 'maplibre-gl';

import type { Box, Screen } from './callouts';

/** Which part of the card touches the checkpoint. The first is best: above, centred. */
const ANCHORS: PositionAnchor[] = [
  'bottom',
  'bottom-left',
  'bottom-right',
  'top',
  'top-left',
  'top-right',
  'left',
  'right',
];
/** The gap between the checkpoint and the arrow of its card. */
export const CARD_GAP = 14;
/** The arrow that joins the card to the checkpoint. It is on whichever side faces the checkpoint. */
const ARROW = 10;

interface Size {
  width: number;
  height: number;
}

/** The anchor that hides least of the card behind the panels and the edges of the map. */
export function cardAnchor(
  point: { x: number; y: number },
  card: Size,
  { width, height, panels }: Pick<Screen, 'width' | 'height' | 'panels'>,
): PositionAnchor {
  const map: Box = { left: 0, top: 0, right: width, bottom: height };
  let best: PositionAnchor = 'bottom';
  let least = Infinity;
  for (const anchor of ANCHORS) {
    const box = cardBox(anchor, point, card);
    const offMap = sharedArea(box, box) - sharedArea(box, map);
    const hidden = panels.reduce((sum, panel) => sum + sharedArea(box, panel), offMap);
    if (hidden >= least) continue;
    least = hidden;
    best = anchor;
  }
  return best;
}

/** The space that the card takes up on the map, with its arrow. */
export function cardBox(anchor: PositionAnchor, point: { x: number; y: number }, card: Size): Box {
  const [left, right] = spread(
    point.x,
    card.width,
    anchor.includes('left'),
    anchor.includes('right'),
  );
  const [top, bottom] = spread(
    point.y,
    card.height,
    anchor.includes('top'),
    anchor.includes('bottom'),
  );
  return { left, right, top, bottom };
}

/** From where to where the card reaches, when it starts at, ends at, or is centred on `at`. */
function spread(at: number, inside: number, isStart: boolean, isEnd: boolean): [number, number] {
  const size = inside + ARROW;
  if (isStart) return [at + CARD_GAP, at + CARD_GAP + size];
  if (isEnd) return [at - CARD_GAP - size, at - CARD_GAP];
  return [at - size / 2, at + size / 2];
}

function sharedArea(a: Box, b: Box): number {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return Math.max(0, width) * Math.max(0, height);
}
