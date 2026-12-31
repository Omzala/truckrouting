/** The freight corridors of the start page, as map data and the layers that draw them. */

import type { Feature, FeatureCollection } from 'geojson';
import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  LayerSpecification,
  Map as MapLibreMap,
} from 'maplibre-gl';

import type { FreightCorridor } from '../api/types';
import { decodePolyline, toMercator, type LonLat } from '../lib/geo';
import { RISK_LEVELS, type RiskColors } from '../lib/risk';
import type { Theme } from '../state/view';

export const FREIGHT_HIT_LAYER = 'freight-hit';
const SOURCE = 'freight';
const LAYERS = ['freight-casing', 'freight-line', 'freight-shield', FREIGHT_HIT_LAYER];

const NONE: FeatureCollection = { type: 'FeatureCollection', features: [] };

export function addFreightLayers(map: MapLibreMap, theme: Theme, colors: RiskColors): void {
  map.addSource(SOURCE, { type: 'geojson', data: NONE });
  for (const layer of layers(theme, colors)) map.addLayer(layer);
}

export function setFreightData(map: MapLibreMap, corridors: FreightCorridor[]): void {
  const features = corridors.flatMap(({ highway, area, geometry, worst }): Feature[] => {
    const line = decodePolyline(geometry);
    const properties = {
      id: `${highway} ${area}`,
      number: highway.replace(/^\D+/, ''),
      level: worst.risk.level,
      // The roughest are drawn last, on top of the others where they cross.
      rank: RISK_LEVELS.indexOf(worst.risk.level),
    };
    return [
      { type: 'Feature', properties, geometry: { type: 'LineString', coordinates: line } },
      { type: 'Feature', properties, geometry: { type: 'Point', coordinates: middleOf(line) } },
    ];
  });
  const source = map.getSource(SOURCE);
  if (source && 'setData' in source) {
    (source as { setData: (data: FeatureCollection) => void }).setData({ ...NONE, features });
  }
  const visibility = features.length > 0 ? 'visible' : 'none';
  for (const layer of LAYERS) map.setLayoutProperty(layer, 'visibility', visibility);
}

/** Makes one corridor stand out, and the others step back. */
export function pointAtFreight(map: MapLibreMap, corridor: string | null): void {
  const isPointed: ExpressionSpecification = ['==', ['get', 'id'], corridor ?? ''];
  const others = corridor === null ? 1 : 0.3;
  map.setPaintProperty('freight-line', 'line-width', ['case', isPointed, 7, 4.5]);
  map.setPaintProperty('freight-line', 'line-opacity', ['case', isPointed, 1, others]);
  map.setPaintProperty('freight-casing', 'line-width', ['case', isPointed, 11, 7.5]);
  map.setPaintProperty('freight-casing', 'line-opacity', ['case', isPointed, 1, others]);
  map.setPaintProperty('freight-shield', 'icon-opacity', ['case', isPointed, 1, others]);
  map.setPaintProperty('freight-shield', 'text-opacity', ['case', isPointed, 1, others]);
}

/** Halfway along a line, by distance and not by number of points. */
function middleOf(line: LonLat[]): LonLat {
  const lengths = line.map((point, i) => {
    const [x, y] = toMercator(point);
    const [fromX, fromY] = toMercator(line[i - 1] ?? point);
    return Math.hypot(x - fromX, y - fromY);
  });
  let left = lengths.reduce((sum, length) => sum + length, 0) / 2;
  return line[lengths.findIndex((length) => (left -= length) <= 0)] ?? [0, 0];
}

function layers(theme: Theme, colors: RiskColors): LayerSpecification[] {
  const color = [
    'match',
    ['get', 'level'],
    ...Object.entries(colors).flat(),
    colors.low,
  ] as unknown as DataDrivenPropertyValueSpecification<string>;
  const line = {
    'line-cap': 'round',
    'line-join': 'round',
    'line-sort-key': ['get', 'rank'],
  } as const;
  return [
    {
      id: 'freight-casing',
      type: 'line',
      source: SOURCE,
      layout: { ...line, 'line-sort-key': ['get', 'rank'] },
      paint: { 'line-color': theme === 'dark' ? '#050909' : '#16312f', 'line-width': 7.5 },
    },
    {
      id: 'freight-line',
      type: 'line',
      source: SOURCE,
      layout: { ...line, 'line-sort-key': ['get', 'rank'] },
      paint: { 'line-color': color, 'line-width': 4.5 },
    },
    {
      id: 'freight-shield',
      type: 'symbol',
      source: SOURCE,
      filter: ['==', ['geometry-type'], 'Point'],
      layout: {
        'icon-image': 'shield-interstate',
        'icon-allow-overlap': true,
        'text-allow-overlap': true,
        'text-field': ['get', 'number'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
        'text-offset': [0, 0.12],
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'text-color': '#ffffff' },
    },
    {
      id: FREIGHT_HIT_LAYER,
      type: 'line',
      source: SOURCE,
      paint: { 'line-width': 24, 'line-opacity': 0 },
    },
  ];
}
