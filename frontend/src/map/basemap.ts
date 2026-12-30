/**
 * The map's own look: quiet land and water, clear highways, few labels.
 *
 * Tiles come from OpenFreeMap (OpenStreetMap data in the OpenMapTiles layout). The style is
 * written here and not loaded from a server, so the weather is the only colourful thing on it.
 */

import type { FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

import type { Theme } from '../state/view';

const TILES = 'https://tiles.openfreemap.org';

/** Layers of ours go under these: the heatmap below the roads, the routes below the names. */
export const FIRST_ROAD_LAYER = 'road-minor';
export const FIRST_LABEL_LAYER = 'label-road-shield';

interface Palette {
  land: string;
  green: string;
  water: string;
  waterText: string;
  road: string;
  roadEdge: string;
  highway: string;
  highwayEdge: string;
  border: string;
  text: string;
  textFaint: string;
  halo: string;
}

const PALETTES: Record<Theme, Palette> = {
  light: {
    land: '#f3f4f1',
    green: '#e6ebe0',
    water: '#cbd9de',
    waterText: '#6d8790',
    road: '#ffffff',
    roadEdge: '#dcdfda',
    highway: '#ffffff',
    highwayEdge: '#aab3b0',
    border: '#9aa5a2',
    text: '#2b3a38',
    textFaint: '#66736f',
    halo: '#f8f9f7',
  },
  dark: {
    land: '#18211f',
    green: '#1c2824',
    water: '#0d1516',
    waterText: '#5c7478',
    road: '#2a3532',
    roadEdge: '#18211f',
    highway: '#46544f',
    highwayEdge: '#111918',
    border: '#5b6965',
    text: '#d3dbd7',
    textFaint: '#8d9a95',
    halo: '#121a18',
  },
};

export function basemap(theme: Theme): StyleSpecification {
  const c = PALETTES[theme];
  const roads = { source: 'map', 'source-layer': 'transportation' } as const;
  const roadNames = { source: 'map', 'source-layer': 'transportation_name' } as const;
  const places = { source: 'map', 'source-layer': 'place' } as const;
  const name = ['coalesce', ['get', 'name_en'], ['get', 'name']] as unknown as string;
  const halo = { 'text-halo-color': c.halo, 'text-halo-width': 1.4 };

  const layers: LayerSpecification[] = [
    { id: 'land', type: 'background', paint: { 'background-color': c.land } },
    {
      id: 'park',
      type: 'fill',
      source: 'map',
      'source-layer': 'park',
      paint: { 'fill-color': c.green, 'fill-opacity': 0.8 },
    },
    {
      id: 'wood',
      type: 'fill',
      source: 'map',
      'source-layer': 'landcover',
      filter: isClass('wood'),
      paint: { 'fill-color': c.green, 'fill-opacity': 0.6 },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'map',
      'source-layer': 'water',
      paint: { 'fill-color': c.water },
    },
    {
      id: 'river',
      type: 'line',
      source: 'map',
      'source-layer': 'waterway',
      minzoom: 6,
      filter: isClass('river'),
      paint: { 'line-color': c.water, 'line-width': widthByZoom(6, 0.6, 12, 3) },
    },
    {
      id: FIRST_ROAD_LAYER,
      type: 'line',
      ...roads,
      minzoom: 11,
      filter: isClass('secondary', 'tertiary', 'minor', 'service'),
      paint: { 'line-color': c.road, 'line-width': widthByZoom(11, 0.6, 16, 8) },
    },
    {
      id: 'road-main-edge',
      type: 'line',
      ...roads,
      minzoom: 7,
      filter: isClass('trunk', 'primary'),
      paint: { 'line-color': c.roadEdge, 'line-width': widthByZoom(7, 1.2, 14, 9) },
    },
    {
      id: 'road-main',
      type: 'line',
      ...roads,
      minzoom: 7,
      filter: isClass('trunk', 'primary'),
      paint: { 'line-color': c.road, 'line-width': widthByZoom(7, 0.5, 14, 6) },
    },
    {
      id: 'road-highway-edge',
      type: 'line',
      ...roads,
      minzoom: 4,
      filter: isClass('motorway'),
      layout: { 'line-join': 'round' },
      paint: { 'line-color': c.highwayEdge, 'line-width': widthByZoom(4, 0.9, 14, 12) },
    },
    {
      id: 'road-highway',
      type: 'line',
      ...roads,
      minzoom: 6,
      filter: isClass('motorway'),
      layout: { 'line-join': 'round' },
      paint: { 'line-color': c.highway, 'line-width': widthByZoom(6, 0.5, 14, 8) },
    },
    {
      id: 'border-state',
      type: 'line',
      source: 'map',
      'source-layer': 'boundary',
      filter: isLandBorder(4),
      paint: {
        'line-color': c.border,
        'line-width': widthByZoom(3, 0.5, 10, 1.4),
        'line-dasharray': [3, 2],
        'line-opacity': 0.8,
      },
    },
    {
      id: 'border-country',
      type: 'line',
      source: 'map',
      'source-layer': 'boundary',
      filter: isLandBorder(2),
      paint: { 'line-color': c.border, 'line-width': widthByZoom(3, 1, 10, 2.4) },
    },
    {
      id: FIRST_LABEL_LAYER,
      type: 'symbol',
      ...roadNames,
      minzoom: 6,
      filter: [
        'all',
        ['in', ['get', 'network'], ['literal', ['us-interstate', 'us-highway']]],
        ['<=', ['get', 'ref_length'], 3],
      ],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 420,
        'icon-image': [
          'match',
          ['get', 'network'],
          'us-interstate',
          'shield-interstate',
          'shield-us',
        ],
        'icon-size': 0.72,
        'icon-rotation-alignment': 'viewport',
        'text-field': ['get', 'ref'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 9.5,
        'text-offset': [0, 0.12],
        'text-rotation-alignment': 'viewport',
      },
      paint: {
        'text-color': ['match', ['get', 'network'], 'us-interstate', '#ffffff', '#1a1f1e'],
        'icon-opacity': 0.9,
      },
    },
    {
      id: 'label-water',
      type: 'symbol',
      source: 'map',
      'source-layer': 'water_name',
      minzoom: 4,
      filter: ['==', ['geometry-type'], 'Point'],
      layout: {
        'text-field': name,
        'text-font': ['Noto Sans Italic'],
        'text-size': 12,
        'text-max-width': 6,
      },
      paint: { 'text-color': c.waterText },
    },
    {
      id: 'label-town',
      type: 'symbol',
      ...places,
      minzoom: 8,
      filter: isClass('town', 'village'),
      layout: {
        'text-field': name,
        'text-font': ['Noto Sans Regular'],
        'text-size': 11.5,
        'text-max-width': 8,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'text-color': c.textFaint, ...halo },
    },
    {
      id: 'label-city',
      type: 'symbol',
      ...places,
      minzoom: 4,
      filter: isClass('city'),
      layout: {
        'text-field': name,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11, 10, 16],
        'text-max-width': 8,
        'text-padding': 6,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'text-color': c.text, ...halo },
    },
    {
      id: 'label-state',
      type: 'symbol',
      ...places,
      minzoom: 3,
      maxzoom: 7,
      filter: isClass('state'),
      layout: {
        'text-field': name,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 3, 9.5, 6, 13],
        'text-letter-spacing': 0.08,
        'text-max-width': 7,
      },
      paint: { 'text-color': c.textFaint, 'text-opacity': 0.75, ...halo },
    },
  ];

  return {
    version: 8,
    glyphs: `${TILES}/fonts/{fontstack}/{range}.pbf`,
    sources: { map: { type: 'vector', url: `${TILES}/planet` } },
    layers,
  };
}

const isClass = (...classes: string[]): FilterSpecification => [
  'in',
  ['get', 'class'],
  ['literal', classes],
];

const isLandBorder = (level: number): FilterSpecification => [
  'all',
  ['==', ['get', 'admin_level'], level],
  ['!=', ['get', 'maritime'], 1],
];

/** Line widths grow smoothly between two zoom levels. */
function widthByZoom(fromZoom: number, from: number, toZoom: number, to: number) {
  return ['interpolate', ['exponential', 1.5], ['zoom'], fromZoom, from, toZoom, to] as [
    'interpolate',
    ['exponential', number],
    ['zoom'],
    ...number[],
  ];
}
