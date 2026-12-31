/** How much of the map the panels on top of it leave free. */

import type { Box, Screen } from './callouts';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

type Area = Pick<Screen, 'width' | 'height' | 'panels'>;

/**
 * A panel along a side takes that side away: the trip on the left, the board on the right, the
 * timeline at the bottom. A small one in a corner, such as the legend, takes nothing.
 */
export function insetsOf({ width, height, panels }: Area): Insets {
  const isTall = ({ top, bottom }: Box) => bottom - top > height * 0.5;
  const isWide = ({ left, right }: Box) => right - left > width * 0.4;
  const insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  for (const panel of panels) {
    if (panel.right <= 0 || panel.left >= width || panel.bottom <= 0 || panel.top >= height)
      continue;
    const middle = (panel.left + panel.right) / 2;
    if (isTall(panel)) {
      if (middle < width / 2) insets.left = Math.max(insets.left, panel.right);
      else insets.right = Math.max(insets.right, width - panel.left);
    } else if (isWide(panel) && (panel.top + panel.bottom) / 2 > height / 2) {
      insets.bottom = Math.max(insets.bottom, height - panel.top);
    }
  }
  return insets;
}
