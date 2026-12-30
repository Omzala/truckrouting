/** Draws the corridor: a soft-edged band around the routes, which the heatmap is cut out with. */

import { mercatorWidthMiles, toMercator, type LonLat } from '../../lib/geo';
import type { WeatherField } from './field';

const LONGEST_SIDE = 640;
/** Drawing the band from wide to narrow, each stroke brighter, fades its edge. */
const STROKES = 28;
/** The share of the band's width that fades. */
const SOFTNESS = 0.6;

export function drawCorridorMask(
  routes: LonLat[][],
  halfWidthMiles: number,
  { x, y, step, width, height }: WeatherField,
): HTMLCanvasElement {
  const spanX = (width - 1) * step;
  const spanY = (height - 1) * step;
  const scale = LONGEST_SIDE / Math.max(spanX, spanY);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(spanX * scale));
  canvas.height = Math.max(1, Math.round(spanY * scale));

  const context = canvas.getContext('2d');
  if (!context) return canvas;
  context.fillStyle = '#000';
  context.fillRect(0, 0, canvas.width, canvas.height);

  // Bands add up where they overlap, so there is no faint seam halfway between two routes.
  context.globalCompositeOperation = 'lighter';
  const halfWidth = (halfWidthMiles / mercatorWidthMiles(y + spanY / 2)) * scale;
  for (const points of routes) {
    const path = new Path2D();
    for (const point of points) {
      const [mapX, mapY] = toMercator(point);
      path.lineTo((mapX - x) * scale, (mapY - y) * scale);
    }
    const band = drawBand(path, halfWidth, canvas.width, canvas.height);
    if (band) context.drawImage(band, 0, 0);
  }
  return canvas;
}

/** One route's band: full brightness along the road, fading out towards the edge. */
function drawBand(path: Path2D, halfWidth: number, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (let i = 1; i <= STROKES; i++) {
    const progress = i / STROKES;
    const brightness = Math.round(255 * progress * progress * (3 - 2 * progress));
    context.lineWidth = 2 * halfWidth * (1 - SOFTNESS * progress);
    context.strokeStyle = `rgb(${brightness} ${brightness} ${brightness})`;
    context.stroke(path);
  }
  return canvas;
}
