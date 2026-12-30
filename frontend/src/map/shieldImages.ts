/** Draws the highway signs that the map puts on its roads. */

import type { Map as MapLibreMap } from 'maplibre-gl';

import { INTERSTATE_BAND, SHIELD_PATHS } from '../lib/shields';

const SIZE = 60;
const PIXEL_RATIO = 2;

export function addShieldImages(map: MapLibreMap): void {
  for (const kind of ['interstate', 'us'] as const) {
    const id = `shield-${kind}`;
    const image = drawShield(kind);
    if (image && !map.hasImage(id)) map.addImage(id, image, { pixelRatio: PIXEL_RATIO });
  }
}

function drawShield(kind: 'interstate' | 'us'): ImageData | null {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d');
  if (!context) return null;

  const outline = new Path2D(SHIELD_PATHS[kind]);
  if (kind === 'interstate') {
    context.save();
    context.clip(outline);
    context.fillStyle = '#1d4f91';
    context.fillRect(0, 0, SIZE, SIZE);
    context.fillStyle = '#b22234';
    context.fillRect(0, 0, SIZE, INTERSTATE_BAND);
    context.restore();
    context.strokeStyle = '#ffffff';
  } else {
    context.fillStyle = '#ffffff';
    context.fill(outline);
    context.strokeStyle = '#1a1f1e';
  }
  context.lineWidth = 3.5;
  context.stroke(outline);
  return context.getImageData(0, 0, SIZE, SIZE);
}
