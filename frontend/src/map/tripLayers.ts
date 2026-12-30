/** The routes and checkpoints of a trip, as map data and the layers that draw it. */

import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  Map as MapLibreMap,
} from 'maplibre-gl';
import type { Feature, FeatureCollection } from 'geojson';

import type { Checkpoint } from '../api/types';
import { formatClock } from '../lib/format';
import type { LonLat } from '../lib/geo';
import type { Journey } from '../lib/journey';
import type { RiskColors } from '../lib/risk';
import type { Theme } from '../state/view';
import { FIRST_LABEL_LAYER } from './basemap';

export const CHECKPOINT_LAYER = 'checkpoint';
export const ROUTE_HIT_LAYER = 'route-hit';

const SOURCES = [
  'trip-preview',
  'trip-lines',
  'trip-stretches',
  'trip-checkpoints',
  'trip-rests',
] as const;
type SourceId = (typeof SOURCES)[number];

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

const CASING: Record<Theme, string> = { light: '#16312f', dark: '#050909' };
const RING: Record<Theme, string> = { light: '#ffffff', dark: '#0e1716' };
const TEXT: Record<Theme, string> = { light: '#16211f', dark: '#eef3f1' };

const ROUTE: ExpressionSpecification = ['get', 'route'];

export function addTripLayers(map: MapLibreMap, theme: Theme, colors: RiskColors): void {
  for (const id of SOURCES) map.addSource(id, { type: 'geojson', data: EMPTY });
  if (!map.hasImage('rest-area')) {
    const sign = drawRestSign();
    if (sign) map.addImage('rest-area', sign, { pixelRatio: 2 });
  }
  for (const layer of tripLayers(theme, colors)) map.addLayer(layer, FIRST_LABEL_LAYER);
  // Arrival times go above the town names, since they are what the map is for.
  map.addLayer(etaLayer(theme));
}

export function setPreviewData(map: MapLibreMap, lines: LonLat[][]): void {
  setData(
    map,
    'trip-preview',
    lines.map((coordinates) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates },
    })),
  );
}

export function setTripData(map: MapLibreMap, journeys: Journey[]): void {
  setData(map, 'trip-lines', journeys.map(lineOf));
  setData(map, 'trip-stretches', journeys.flatMap(stretchesOf));
  setData(map, 'trip-checkpoints', journeys.flatMap(checkpointsOf));
  setData(map, 'trip-rests', journeys.flatMap(restsOf));
}

/** Draws one route boldly, with its rest stops and arrival times, and the others behind it. */
export function setSelectedRoute(map: MapLibreMap, routeId: string): void {
  const selected: FilterSpecification = ['==', ROUTE, routeId];
  const others: FilterSpecification = ['!=', ROUTE, routeId];
  for (const id of ['other-casing', 'other-risk', 'other-checkpoint']) map.setFilter(id, others);
  for (const id of ['route-casing', 'route-risk', CHECKPOINT_LAYER, 'checkpoint-eta', 'rest']) {
    map.setFilter(id, selected);
  }
}

export function setPointedCheckpoint(map: MapLibreMap, routeId: string, index: number | null) {
  map.setFilter('checkpoint-pointed', [
    'all',
    ['==', ROUTE, routeId],
    ['==', ['get', 'index'], index ?? -1],
  ]);
}

function tripLayers(theme: Theme, colors: RiskColors): LayerSpecification[] {
  const none: FilterSpecification = ['==', ROUTE, ''];
  const riskColor = [
    'match',
    ['get', 'level'],
    ...Object.entries(colors).flat(),
    colors.low,
  ] as unknown as DataDrivenPropertyValueSpecification<string>;
  const line = { 'line-cap': 'round', 'line-join': 'round' } as const;
  const thicker = (atZoom4: number, atZoom12: number) =>
    ['interpolate', ['linear'], ['zoom'], 4, atZoom4, 12, atZoom12] as unknown as number;

  return [
    {
      id: 'preview',
      type: 'line',
      source: 'trip-preview',
      layout: line,
      paint: { 'line-color': CASING[theme], 'line-width': thicker(4.5, 8), 'line-opacity': 0.6 },
    },
    {
      id: 'other-casing',
      type: 'line',
      source: 'trip-lines',
      filter: none,
      layout: line,
      paint: { 'line-color': CASING[theme], 'line-width': thicker(4.5, 8), 'line-opacity': 0.55 },
    },
    {
      id: 'other-risk',
      type: 'line',
      source: 'trip-stretches',
      filter: none,
      layout: line,
      paint: { 'line-color': riskColor, 'line-width': thicker(2.5, 5) },
    },
    {
      id: 'other-checkpoint',
      type: 'circle',
      source: 'trip-checkpoints',
      minzoom: 4.5,
      filter: none,
      paint: {
        'circle-color': riskColor,
        'circle-radius': thicker(2, 5),
        'circle-stroke-color': RING[theme],
        'circle-stroke-width': 1,
      },
    },
    {
      id: 'route-casing',
      type: 'line',
      source: 'trip-lines',
      filter: none,
      layout: line,
      paint: { 'line-color': CASING[theme], 'line-width': thicker(8, 14) },
    },
    {
      id: 'route-risk',
      type: 'line',
      source: 'trip-stretches',
      filter: none,
      layout: line,
      paint: { 'line-color': riskColor, 'line-width': thicker(5, 9.5) },
    },
    {
      id: CHECKPOINT_LAYER,
      type: 'circle',
      source: 'trip-checkpoints',
      filter: none,
      paint: {
        'circle-color': riskColor,
        'circle-radius': thicker(3.4, 9),
        'circle-stroke-color': RING[theme],
        'circle-stroke-width': thicker(1.5, 2.5),
      },
    },
    {
      id: 'checkpoint-pointed',
      type: 'circle',
      source: 'trip-checkpoints',
      filter: none,
      paint: {
        'circle-color': riskColor,
        'circle-radius': thicker(8, 13),
        'circle-stroke-color': TEXT[theme],
        'circle-stroke-width': 3,
      },
    },
    {
      id: 'rest',
      type: 'symbol',
      source: 'trip-rests',
      filter: none,
      layout: {
        'icon-image': 'rest-area',
        'icon-offset': [0, -22],
        'icon-allow-overlap': true,
      },
    },
    {
      // Invisible and wide, so that a route can be tapped with a gloved finger.
      id: ROUTE_HIT_LAYER,
      type: 'line',
      source: 'trip-lines',
      layout: line,
      paint: { 'line-width': 26, 'line-opacity': 0 },
    },
  ];
}

function etaLayer(theme: Theme): LayerSpecification {
  return {
    id: 'checkpoint-eta',
    type: 'symbol',
    source: 'trip-checkpoints',
    filter: ['==', ROUTE, ''],
    layout: {
      'text-field': ['get', 'eta'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12,
      'text-variable-anchor': ['bottom', 'top', 'right', 'left'],
      'text-radial-offset': 0.9,
      'text-padding': 10,
      'symbol-sort-key': ['-', ['get', 'severity']],
    },
    paint: {
      'text-color': TEXT[theme],
      'text-halo-color': RING[theme],
      'text-halo-width': 1.8,
    },
  };
}

function setData(map: MapLibreMap, id: SourceId, features: Feature[]): void {
  const source = map.getSource(id);
  if (source && 'setData' in source) {
    (source as { setData: (data: FeatureCollection) => void }).setData({
      type: 'FeatureCollection',
      features,
    });
  }
}

const lineOf = ({ route, points }: Journey): Feature => ({
  type: 'Feature',
  properties: { route: route.id },
  geometry: { type: 'LineString', coordinates: points },
});

const stretchesOf = ({ route, points }: Journey): Feature[] =>
  route.stretches.map(({ level, from_vertex, to_vertex }) => ({
    type: 'Feature',
    properties: { route: route.id, level },
    geometry: { type: 'LineString', coordinates: points.slice(from_vertex, to_vertex + 1) },
  }));

const checkpointsOf = ({ route, points }: Journey): Feature[] =>
  route.checkpoints.map((checkpoint, index) => ({
    type: 'Feature',
    properties: {
      route: route.id,
      index,
      level: checkpoint.risk.level,
      severity: severityOf(checkpoint),
      eta: formatClock(checkpoint.eta, checkpoint.timezone),
    },
    geometry: { type: 'Point', coordinates: points[checkpoint.vertex] ?? [0, 0] },
  }));

const restsOf = ({ route, points }: Journey): Feature[] =>
  route.rests
    .filter(({ kind }) => kind === 'off_duty')
    .map(({ vertex }) => ({
      type: 'Feature',
      properties: { route: route.id },
      geometry: { type: 'Point', coordinates: points[vertex] ?? [0, 0] },
    }));

/** Where labels compete for room, the dangerous checkpoints win. */
const severityOf = ({ risk }: Checkpoint) =>
  ['low', 'moderate', 'high', 'severe', 'no_travel'].indexOf(risk.level);

/** A blue highway service sign with a bed on it. */
function drawRestSign(): ImageData | null {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = '#ffffff';
  context.beginPath();
  context.roundRect(0, 0, size, size, 11);
  context.fill();
  context.fillStyle = '#1d4f91';
  context.beginPath();
  context.roundRect(3, 3, size - 6, size - 6, 8);
  context.fill();
  context.translate(9, 9);
  context.scale(1.25, 1.25);
  context.strokeStyle = '#ffffff';
  context.lineWidth = 2.4;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.stroke(new Path2D('M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9'));
  return context.getImageData(0, 0, size, size);
}
