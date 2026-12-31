/** The road signs on the map, drawn once and handed to the map library as pictures. */

import type { Map as MapLibreMap } from 'maplibre-gl';

/** Pictures are drawn at twice their size, to be sharp on every screen. */
const SCALE = 2;

const BED = 'M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9';
const EXCLAMATION = 'M12 5v8M12 18v.01';
const LETTER_P = 'M8 20V4h5a5 5 0 0 1 0 10H8';

export function addSignImages(map: MapLibreMap): void {
  const signs: Record<string, ImageData | null> = {
    'rest-area': drawSquare(24, '#1d4f91', BED),
    parking: drawSquare(20, '#1d4f91', LETTER_P),
    caution: drawDiamond(30, '#ffd100', '#17130a', EXCLAMATION),
  };
  for (const [name, picture] of Object.entries(signs)) {
    if (picture && !map.hasImage(name)) map.addImage(name, picture, { pixelRatio: SCALE });
  }
}

/** A blue service sign with a white edge. */
function drawSquare(size: number, color: string, icon: string): ImageData | null {
  const context = canvasOf(size);
  if (!context) return null;
  context.fillStyle = '#ffffff';
  roundRect(context, 0, size, size * 0.23);
  context.fillStyle = color;
  roundRect(context, 1.5, size - 3, size * 0.17);
  drawIcon(context, size, size * 0.62, '#ffffff', icon);
  return context.getImageData(0, 0, size * SCALE, size * SCALE);
}

/** A yellow warning sign, standing on its corner. */
function drawDiamond(size: number, color: string, edge: string, icon: string): ImageData | null {
  const context = canvasOf(size);
  if (!context) return null;
  const side = size / Math.SQRT2 - 1;
  context.save();
  context.translate(size / 2, size / 2);
  context.rotate(Math.PI / 4);
  context.translate(-side / 2, -side / 2);
  context.fillStyle = edge;
  roundRect(context, 0, side, 4);
  context.fillStyle = color;
  roundRect(context, 1.8, side - 3.6, 3);
  context.restore();
  drawIcon(context, size, size * 0.6, edge, icon);
  return context.getImageData(0, 0, size * SCALE, size * SCALE);
}

function canvasOf(size: number): CanvasRenderingContext2D | null {
  const canvas = document.createElement('canvas');
  canvas.width = size * SCALE;
  canvas.height = size * SCALE;
  const context = canvas.getContext('2d');
  context?.scale(SCALE, SCALE);
  return context;
}

function roundRect(context: CanvasRenderingContext2D, at: number, side: number, radius: number) {
  context.beginPath();
  context.roundRect(at, at, side, side, radius);
  context.fill();
}

/** Draws an icon of 24 by 24 units in the middle of a sign. */
function drawIcon(
  context: CanvasRenderingContext2D,
  signSize: number,
  iconSize: number,
  color: string,
  path: string,
): void {
  context.save();
  context.translate((signSize - iconSize) / 2, (signSize - iconSize) / 2);
  context.scale(iconSize / 24, iconSize / 24);
  context.strokeStyle = color;
  context.lineWidth = 3;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.stroke(new Path2D(path));
  context.restore();
}
