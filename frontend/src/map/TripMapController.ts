/**
 * Everything that touches the map library. React tells it what to show; it reports what was
 * clicked. Nothing here causes a React render while the map moves or the slider plays.
 */

import {
  AttributionControl,
  LngLat,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type LngLatBoundsLike,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

import type { Place } from '../api/types';
import { formatDuration } from '../lib/format';
import { boundsOf, toMercator, type LonLat } from '../lib/geo';
import { truckAt, type Journey } from '../lib/journey';
import { readRiskColors } from '../lib/risk';
import type { HeatmapLayer as Shown, Theme } from '../state/view';
import { basemap, FIRST_ROAD_LAYER } from './basemap';
import { placeCallouts, type Callout, type Screen } from './callouts';
import { CARD_GAP, cardAnchor } from './cardAnchor';
import { HeatmapLayer, type HeatmapContent } from './heatmap/HeatmapLayer';
import styles from './map.module.css';
import { addShieldImages } from './shieldImages';
import {
  addTripLayers,
  CHECKPOINT_LAYER,
  hang,
  ROUTE_HIT_LAYER,
  setPointedCheckpoint,
  setPreviewData,
  setRoom,
  setSelectedRoute,
  setTripData,
} from './tripLayers';

// Served from our own address, so the security policy needs no exception for workers.
setWorkerUrl(workerUrl);

const UNITED_STATES: LngLatBoundsLike = [-124.5, 25, -67, 49];
const TRUCK_ICON =
  'M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14M7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z';

export interface MapEvents {
  onRouteClick: (routeId: string) => void;
  onCheckpointHover: (index: number | null) => void;
  onCheckpointClick: (index: number) => void;
  /** A click on the map where there is no route or checkpoint. */
  onBackgroundClick: () => void;
  /** The place under the cursor, or null when it leaves the map. */
  onCursor: (place: LonLat | null) => void;
}

export class TripMapController {
  private readonly map: MapLibreMap;
  private heatmap: HeatmapLayer;
  private readonly popup = new Popup({
    closeButton: false,
    closeOnClick: false,
    className: styles.popup ?? '',
    offset: CARD_GAP,
    maxWidth: 'none',
  });
  private endMarkers: Marker[] = [];
  private callouts: Callout[] = [];
  private signs: { routeId: string; marker: Marker }[] = [];
  private trucks: { routeId: string; marker: Marker }[] = [];

  private theme: Theme;
  private journeys: Journey[] = [];
  private preview: LonLat[][] = [];
  private selected = '';
  private pointed: number | null = null;
  private heatmapContent: HeatmapContent | null = null;
  private shown: Shown = 'risk';
  private hour = 0;
  private isStyleReady = false;

  constructor(
    container: HTMLElement,
    theme: Theme,
    private readonly events: MapEvents,
  ) {
    this.theme = theme;
    this.heatmap = new HeatmapLayer(readRiskColors());
    this.map = new MapLibreMap({
      container,
      style: basemap(theme),
      bounds: UNITED_STATES,
      fitBoundsOptions: { padding: 20 },
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxZoom: 14,
      minZoom: 2.5,
      renderWorldCopies: false,
      fadeDuration: 150,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    this.map.addControl(new NavigationControl({ showCompass: false }), 'top-left');
    this.map.addControl(new AttributionControl({ compact: true }), 'bottom-right');

    this.map.on('style.load', () => {
      this.isStyleReady = true;
      this.addLayers();
    });
    this.map.on('error', ({ error }) => {
      // Usually a tile that did not load. The routes and the heatmap do not need it.
      console.warn('Map:', error.message);
    });
    this.map.on('webglcontextrestored', () => {
      this.map.setStyle(basemap(this.theme), { diff: false });
    });
    this.listen();
  }

  destroy(): void {
    this.map.remove();
  }

  setTheme(theme: Theme): void {
    if (theme === this.theme) return;
    this.theme = theme;
    this.isStyleReady = false;
    this.heatmap = new HeatmapLayer(readRiskColors());
    this.map.setStyle(basemap(theme), { diff: false });
  }

  /** Marks the two ends as soon as they are chosen, before there is a route between them. */
  setEnds(origin: Place | null, destination: Place | null): void {
    for (const marker of this.endMarkers) marker.remove();
    this.endMarkers = [];
    for (const [place, className] of [
      [origin, styles.origin],
      [destination, styles.destination],
    ] as const) {
      if (!place) continue;
      const element = document.createElement('div');
      element.className = className ?? '';
      element.append(document.createElement('i'));
      this.endMarkers.push(
        new Marker({ element, anchor: place === destination ? 'bottom' : 'center' })
          .setLngLat([place.lon, place.lat])
          .addTo(this.map),
      );
    }
  }

  /** Draws routes whose risk is not known yet. */
  setPreview(lines: LonLat[][]): void {
    this.preview = lines;
    if (this.isStyleReady) setPreviewData(this.map, lines);
  }

  setTrip(journeys: Journey[]): void {
    this.journeys = journeys;
    for (const { marker } of [...this.signs, ...this.trucks]) marker.remove();
    this.callouts = journeys.length
      ? placeCallouts(journeys, this.wholeTrip(journeys.flatMap(({ points }) => points)).screen)
      : [];
    this.signs = this.callouts.map((callout) => ({
      routeId: callout.route.id,
      marker: this.addSign(callout),
    }));
    this.trucks = journeys.map(({ route }) => ({
      routeId: route.id,
      marker: this.addTruck(),
    }));
    if (this.isStyleReady) this.showTrip();
    this.moveTrucks();
  }

  selectRoute(routeId: string): void {
    this.selected = routeId;
    if (this.isStyleReady && this.journeys.length > 0) setSelectedRoute(this.map, routeId);
    for (const { routeId: id, marker } of [...this.signs, ...this.trucks]) {
      marker.getElement().toggleAttribute('data-selected', id === routeId);
    }
  }

  /** Emphasises a checkpoint of the selected route and opens `details` on it. */
  pointAt(index: number | null, details: HTMLElement): void {
    this.pointed = index;
    if (this.isStyleReady && this.selected) setPointedCheckpoint(this.map, this.selected, index);
    const journey = this.journeys.find(({ route }) => route.id === this.selected);
    const checkpoint = index === null ? undefined : journey?.route.checkpoints[index];
    const position = journey?.points[checkpoint?.vertex ?? -1];
    if (position) this.popup.setLngLat(position).setDOMContent(details).addTo(this.map);
    else this.popup.remove();
    this.turnCard();
  }

  /** Brings a checkpoint into view if it is not already. */
  reveal(index: number): void {
    const journey = this.journeys.find(({ route }) => route.id === this.selected);
    const position = journey?.points[journey.route.checkpoints[index]?.vertex ?? -1];
    if (!position) return;
    const { x, y } = this.map.project(position);
    const { clientWidth: width, clientHeight: height } = this.map.getContainer();
    const isVisible = x > 60 && x < width - 60 && y > 180 && y < height - 220;
    if (!isVisible) this.map.easeTo({ center: position, duration: 600 });
  }

  setHeatmap(content: HeatmapContent | null): void {
    this.heatmapContent = content;
    this.heatmap.setContent(content);
  }

  setShown(shown: Shown): void {
    this.shown = shown;
    this.heatmap.setShown(shown);
  }

  setHour(hour: number): void {
    this.hour = hour;
    this.heatmap.setHour(hour);
    this.moveTrucks();
  }

  /** Zooms to fit the whole trip. */
  frame(points: LonLat[]): void {
    if (this.map.getContainer().clientWidth === 0) return; // hidden behind the form, on a phone
    this.map.flyTo({ ...this.wholeTrip(points).camera, duration: 900 });
  }

  /** The camera that has all of a trip in view, and what is then where on screen. */
  private wholeTrip(points: LonLat[]) {
    this.map.resize(); // a map that was hidden until now still thinks it has no size
    const { width, height, panels } = this.screen();

    const view = (above: number) => {
      const side = Math.min(70, Math.max(52, width * 0.1));
      const below = Math.min(190, height * 0.42);
      const camera = this.map.cameraForBounds(boundsOf(points), {
        padding: { top: above, bottom: below, left: side, right: side },
        maxZoom: 11,
      });
      const zoom = camera?.zoom ?? this.map.getZoom();
      const center = LngLat.convert(camera?.center ?? this.map.getCenter());
      const scale = 512 * 2 ** zoom;
      const [middleX, middleY] = toMercator([center.lng, center.lat]);
      const project = (point: LonLat): [number, number] => {
        const [x, y] = toMercator(point);
        return [(x - middleX) * scale + width / 2, (y - middleY) * scale + height / 2];
      };
      return { camera: { center, zoom }, screen: { width, height, project, panels } };
    };

    const usual = view(Math.min(110, height * 0.275));
    const isCovered = points.some((point) => {
      const [x, y] = usual.screen.project(point);
      return panels.some((p) => x > p.left && x < p.right && y > p.top && y < p.bottom);
    });
    if (!isCovered) return usual;
    // The legend is only in a corner, so most trips do not have to make room for it.
    const upper = panels.filter((panel) => panel.bottom < height / 2);
    return view(Math.max(0, ...upper.map(({ bottom }) => bottom)) + 16);
  }

  /** The size of the map, and what lies on top: legend, timeline and the library's own controls. */
  private screen(): Pick<Screen, 'width' | 'height' | 'panels'> {
    const container = this.map.getContainer();
    const { width, height, left, top } = container.getBoundingClientRect();
    const onMap = container.parentElement?.querySelectorAll('[data-panel], .maplibregl-ctrl') ?? [];
    const panels = Array.from(onMap, (element) => {
      const panel = element.getBoundingClientRect();
      return {
        left: panel.left - left,
        right: panel.right - left,
        top: panel.top - top,
        bottom: panel.bottom - top,
      };
    });
    return { width, height, panels };
  }

  /** Turns the card of a checkpoint to a side where nothing covers it. */
  private turnCard(): void {
    if (!this.popup.isOpen()) return;
    const card = this.popup.getElement().querySelector<HTMLElement>('.maplibregl-popup-content');
    if (!card) return;
    const size = { width: card.offsetWidth, height: card.offsetHeight };
    const place = this.popup.getLngLat();
    this.popup.options.anchor = cardAnchor(this.map.project(place), size, this.screen());
    this.popup.setLngLat(place); // the library only looks at the anchor when it places the card
  }

  private showTrip(): void {
    setTripData(this.map, this.journeys);
    setRoom(this.map, this.callouts, this.journeys);
  }

  private addLayers(): void {
    const { map } = this;
    addShieldImages(map);
    this.heatmap.setShown(this.shown);
    this.heatmap.setHour(this.hour);
    map.addLayer(this.heatmap, FIRST_ROAD_LAYER);
    this.heatmap.setContent(this.heatmapContent);
    addTripLayers(map, this.theme, readRiskColors());
    this.showTrip();
    setPreviewData(map, this.preview);
    if (this.selected) {
      setSelectedRoute(map, this.selected);
      setPointedCheckpoint(map, this.selected, this.pointed);
    }
  }

  private listen(): void {
    this.map.on('move', () => {
      this.turnCard();
    });
    const { map, events } = this;
    const canvas = map.getCanvas();
    map.on('mousemove', ({ lngLat }) => {
      events.onCursor([lngLat.lng, lngLat.lat]);
    });
    map.on('mouseout', () => {
      events.onCursor(null);
    });
    map.on('click', ({ point }) => {
      if (this.journeys.length === 0 || !this.isStyleReady) return;
      const hits = map.queryRenderedFeatures(point, {
        layers: [CHECKPOINT_LAYER, ROUTE_HIT_LAYER],
      });
      const checkpoint = hits.find(({ layer }) => layer.id === CHECKPOINT_LAYER);
      if (checkpoint) {
        events.onCheckpointClick(Number(checkpoint.properties.index));
        return;
      }
      // Lines overlap near the ends of a trip. Stay on the selected route if it is one of them.
      const routes = hits.map(({ properties }) => String(properties.route));
      if (routes[0] === undefined) events.onBackgroundClick();
      else if (!routes.includes(this.selected)) events.onRouteClick(routes[0]);
    });
    map.on('mousemove', CHECKPOINT_LAYER, ({ features }) => {
      const index: unknown = features?.[0]?.properties.index;
      if (typeof index === 'number') events.onCheckpointHover(index);
    });
    map.on('mouseleave', CHECKPOINT_LAYER, () => {
      events.onCheckpointHover(null);
    });
    for (const layer of [ROUTE_HIT_LAYER, CHECKPOINT_LAYER]) {
      map.on('mouseenter', layer, () => (canvas.style.cursor = 'pointer'));
      map.on('mouseleave', layer, () => (canvas.style.cursor = ''));
    }
  }

  private moveTrucks(): void {
    this.trucks.forEach(({ marker }, i) => {
      const journey = this.journeys[i];
      if (!journey) return;
      const { position, state } = truckAt(journey, this.hour * 3600);
      marker.setLngLat(position);
      const element = marker.getElement();
      if (element.dataset.state !== state) element.dataset.state = state;
    });
  }

  private addTruck(): Marker {
    const element = document.createElement('div');
    element.className = styles.truck ?? '';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', TRUCK_ICON);
    svg.append(path);
    element.append(svg);
    return new Marker({ element, subpixelPositioning: true }).setLngLat([0, 0]).addTo(this.map);
  }

  private addSign(callout: Callout): Marker {
    const { route, position, side, post } = callout;
    const element = document.createElement('button');
    element.type = 'button';
    element.className = styles.callout ?? '';
    element.dataset.side = side;
    element.style.setProperty('--post', `${post}px`);
    element.dataset.level = route.worst;
    const action = document.createElement('span');
    action.className = 'visually-hidden';
    action.textContent = 'Show route ';
    const letter = document.createElement('b');
    letter.textContent = route.id;
    const time = document.createElement('span');
    time.textContent = formatDuration(route.travel_seconds);
    element.append(action, letter, time);
    element.addEventListener('click', (event) => {
      event.stopPropagation();
      this.events.onRouteClick(route.id);
    });
    return new Marker({ element, ...hang(callout) }).setLngLat(position).addTo(this.map);
  }
}
