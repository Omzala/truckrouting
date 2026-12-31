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
import { toMercator, type LonLat } from '../lib/geo';
import { pointAtShare, type Journey } from '../lib/journey';
import type { RiskColors } from '../lib/risk';
import type { Theme } from '../state/view';
import { FIRST_LABEL_LAYER } from './basemap';
import { REST_SIGN, SIGN, type Callout, type Side } from './callouts';
import { addSignImages } from './signImages';

export const CHECKPOINT_LAYER = 'checkpoint';
export const ROUTE_HIT_LAYER = 'route-hit';

const SOURCES = [
  'trip-preview',
  'trip-lines',
  'trip-stretches',
  'trip-checkpoints',
  'trip-rests',
  'trip-parking',
  'trip-cautions',
  'trip-room',
] as const;
type SourceId = (typeof SOURCES)[number];

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

const CASING: Record<Theme, string> = { light: '#16312f', dark: '#050909' };
const RING: Record<Theme, string> = { light: '#ffffff', dark: '#0e1716' };
const TEXT: Record<Theme, string> = { light: '#16211f', dark: '#eef3f1' };

const ROUTE: ExpressionSpecification = ['get', 'route'];

/**
 * Page elements on the map, which its labels cannot see. Each gets an invisible picture under it, so
 * that labels stay clear. Labels also keep 10 pixels to themselves, so the round ones are smaller
 * here than they look.
 */
const ROOM = {
  'room-for-sign': [SIGN.width, SIGN.height],
  'room-for-truck': [18, 18],
  'room-for-pin': [4, 14],
} as const;

interface Hanging {
  anchor: 'bottom' | 'top' | 'left' | 'right' | 'center';
  offset: [number, number];
}

/** How a sign is attached to its spot on the road: by which edge, and how far away. */
export function hang({ side, post }: Callout): Hanging {
  const hangings: Record<Side, Hanging> = {
    above: { anchor: 'bottom', offset: [0, -post] },
    below: { anchor: 'top', offset: [0, post] },
    left: { anchor: 'right', offset: [-post, 0] },
    right: { anchor: 'left', offset: [post, 0] },
  };
  return hangings[side];
}

export function addTripLayers(map: MapLibreMap, theme: Theme, colors: RiskColors): void {
  for (const id of SOURCES) map.addSource(id, { type: 'geojson', data: EMPTY });
  addSignImages(map);
  for (const [name, [width, height]] of Object.entries(ROOM)) {
    if (map.hasImage(name)) continue;
    map.addImage(name, { width, height, data: new Uint8Array(width * height * 4) });
  }
  for (const layer of tripLayers(theme, colors)) map.addLayer(layer, FIRST_LABEL_LAYER);
  // The map gives room to its top layer first. Arrival times win from town names, and give way to
  // everything that would cover them.
  for (const layer of [
    etaLayer(theme),
    parkingLayer(theme),
    CAUTION_LAYER,
    REST_LAYER,
    ROOM_LAYER,
  ]) {
    map.addLayer(layer);
  }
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
  setData(map, 'trip-parking', journeys.flatMap(parkingOf));
  setData(map, 'trip-cautions', journeys.flatMap(cautionsOf));
}

/** Keeps labels clear of the signs, and of the truck and the pin at the two ends of the trip. */
export function setRoom(map: MapLibreMap, callouts: Callout[], journeys: Journey[]): void {
  const room = (image: keyof typeof ROOM, at: LonLat, hanging: Hanging): Feature => ({
    type: 'Feature',
    properties: { image, ...hanging },
    geometry: { type: 'Point', coordinates: at },
  });
  const road = journeys[0]?.points ?? [];
  setData(map, 'trip-room', [
    ...callouts.map((callout) => room('room-for-sign', callout.position, hang(callout))),
    ...road
      .slice(0, 1)
      .map((start) => room('room-for-truck', start, { anchor: 'center', offset: [0, 0] })),
    ...road
      .slice(-1)
      .map((end) => room('room-for-pin', end, { anchor: 'center', offset: [0, -17] })),
  ]);
}

/** Draws one route boldly, with its rest stops and arrival times, and the others behind it. */
export function setSelectedRoute(map: MapLibreMap, routeId: string): void {
  const selected: FilterSpecification = ['==', ROUTE, routeId];
  const others: FilterSpecification = ['!=', ROUTE, routeId];
  for (const id of ['other-casing', 'other-risk', 'other-checkpoint']) map.setFilter(id, others);
  for (const id of [
    'route-casing',
    'route-risk',
    CHECKPOINT_LAYER,
    'checkpoint-eta',
    'rest',
    'parking',
    'caution',
  ]) {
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
      // Invisible and wide, so that a route can be tapped with a gloved finger.
      id: ROUTE_HIT_LAYER,
      type: 'line',
      source: 'trip-lines',
      layout: line,
      paint: { 'line-width': 26, 'line-opacity': 0 },
    },
  ];
}

const REST_LAYER: LayerSpecification = {
  id: 'rest',
  type: 'symbol',
  source: 'trip-rests',
  filter: ['==', ROUTE, ''],
  layout: {
    'icon-image': 'rest-area',
    'icon-offset': [0, -REST_SIGN.height],
    'icon-allow-overlap': true,
  },
};

/** Where the road calls for care that its colour does not show. Stands beside the road. */
const CAUTION_LAYER: LayerSpecification = {
  id: 'caution',
  type: 'symbol',
  source: 'trip-cautions',
  filter: ['==', ROUTE, ''],
  layout: { 'icon-image': 'caution', 'icon-offset': [0, 24], 'icon-allow-overlap': true },
};

function parkingLayer(theme: Theme): LayerSpecification {
  return {
    id: 'parking',
    type: 'symbol',
    source: 'trip-parking',
    minzoom: 5.5,
    filter: ['==', ROUTE, ''],
    layout: {
      'icon-image': 'parking',
      'text-field': ['step', ['zoom'], '', 8, ['get', 'name']],
      'text-font': ['Noto Sans Regular'],
      'text-size': 12,
      'text-anchor': 'left',
      'text-offset': [1.1, 0],
      'text-optional': true,
    },
    paint: {
      'text-color': TEXT[theme],
      'text-halo-color': RING[theme],
      'text-halo-width': 1.6,
    },
  };
}

const ROOM_LAYER: LayerSpecification = {
  id: 'room',
  type: 'symbol',
  source: 'trip-room',
  layout: {
    'icon-image': ['get', 'image'],
    'icon-anchor': ['get', 'anchor'],
    'icon-offset': ['array', 'number', 2, ['get', 'offset']],
    'icon-allow-overlap': true,
  },
};

/** Sides of a checkpoint where a label does not cover the road, best first. In ems, y is down. */
const BESIDE_ROAD: ExpressionSpecification = [
  'match',
  ['get', 'road'],
  // The truck stands on the start, and the pin on the end.
  'leaves-up',
  ['literal', ['top', [0, 1.7]]],
  'leaves-down',
  ['literal', ['bottom', [0, -1.7]]],
  'arrives-from-below',
  ['literal', ['left', [1.5, -1.4], 'right', [-1.5, -1.4]]],
  'arrives-from-above',
  ['literal', ['top', [0, 0.8]]],
  'steep',
  ['literal', ['left', [0.9, 0], 'right', [-0.9, 0]]],
  'rising',
  ['literal', ['bottom-right', [-0.5, -0.5], 'top-left', [0.5, 0.5]]],
  'falling',
  ['literal', ['bottom-left', [0.5, -0.5], 'top-right', [-0.5, 0.5]]],
  ['literal', ['bottom', [0, -0.9], 'top', [0, 0.9]]],
];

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
      'text-variable-anchor-offset': BESIDE_ROAD,
      'text-padding': 10,
      'symbol-sort-key': ['get', 'rank'],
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

const checkpointsOf = (journey: Journey): Feature[] =>
  journey.route.checkpoints.map((checkpoint, index) => ({
    type: 'Feature',
    properties: {
      route: journey.route.id,
      index,
      level: checkpoint.risk.level,
      rank: rankOf(checkpoint, index === 0 || index === journey.route.checkpoints.length - 1),
      road: roadAt(journey, checkpoint.vertex),
      eta: formatClock(checkpoint.eta, checkpoint.timezone),
    },
    geometry: { type: 'Point', coordinates: journey.points[checkpoint.vertex] ?? [0, 0] },
  }));

type RoadShape =
  | 'leaves-up'
  | 'leaves-down'
  | 'arrives-from-below'
  | 'arrives-from-above'
  | 'flat'
  | 'steep'
  | 'rising'
  | 'falling';

/** How the road runs across the screen near one of its points. */
export function roadAt(journey: Journey, vertex: number): RoadShape {
  const length = journey.distances.at(-1) ?? 0;
  const share = length ? (journey.distances[vertex] ?? 0) / length : 0;
  const [fromX, fromY] = toMercator(pointAtShare(journey, share - 0.025));
  const [toX, toY] = toMercator(pointAtShare(journey, share + 0.025));
  if (share === 0) return toY < fromY ? 'leaves-up' : 'leaves-down';
  if (share === 1) return toY < fromY ? 'arrives-from-below' : 'arrives-from-above';
  const across = Math.abs(toX - fromX);
  const up = Math.abs(toY - fromY);
  if (up < across * 0.4) return 'flat';
  if (across < up * 0.4) return 'steep';
  return toX > fromX === toY < fromY ? 'rising' : 'falling';
}

const restsOf = ({ route, points }: Journey): Feature[] =>
  route.rests
    .filter(({ kind }) => kind === 'off_duty')
    .map(({ vertex }) => ({
      type: 'Feature',
      properties: { route: route.id },
      geometry: { type: 'Point', coordinates: points[vertex] ?? [0, 0] },
    }));

const parkingOf = ({ route }: Journey): Feature[] =>
  route.rests.flatMap(({ parking }) =>
    parking.map(({ name, lat, lon }) => ({
      type: 'Feature',
      properties: { route: route.id, name },
      geometry: { type: 'Point', coordinates: [lon, lat] },
    })),
  );

/** One sign where each stretch with a hazard begins, as there would be along the road. */
const cautionsOf = ({ route, points }: Journey): Feature[] =>
  route.checkpoints
    .filter(
      ({ advisories, mile }, i) =>
        advisories.length > 0 &&
        !route.checkpoints[i - 1]?.advisories.length &&
        // Close to an end, the sign would stand on its pin. The list still has it.
        Math.min(mile, route.miles - mile) > route.miles * 0.04,
    )
    .map(({ vertex }) => ({
      type: 'Feature',
      properties: { route: route.id },
      geometry: { type: 'Point', coordinates: points[vertex] ?? [0, 0] },
    }));

/** Which labels get room first: departure and arrival, then the most dangerous checkpoints. */
const rankOf = ({ risk }: Checkpoint, isEnd: boolean) =>
  isEnd ? -1 : ['no_travel', 'severe', 'high', 'moderate', 'low'].indexOf(risk.level);
