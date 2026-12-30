/** Finds a clear spot beside each route for the sign that shows its travel time. */

import type { Route } from '../api/types';
import type { LonLat } from '../lib/geo';
import { pointAtShare, type Journey } from '../lib/journey';

/** Which side of the road the sign stands on. */
export type Side = 'above' | 'below' | 'left' | 'right';

export interface Callout {
  route: Route;
  /** The spot on the road that the sign belongs to. */
  position: LonLat;
  side: Side;
  /** How far the sign stands from the road, in pixels. */
  post: number;
}

/** All in pixels, from the top left corner of the map. */
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The map as the driver first sees the trip. */
export interface Screen {
  width: number;
  height: number;
  project: (point: LonLat) => [x: number, y: number];
  /** What lies on top of the map, such as the legend. */
  panels: Box[];
}

interface Spot {
  point: LonLat;
  x: number;
  y: number;
  /** The length of road that this spot stands for. */
  length: number;
}

export const SIGN = { width: 108, height: 30 };
/** The rest stop sign: its size, and how far its middle is above the road. */
export const REST_SIGN = { size: 24, height: 22 };

const SIDES: Side[] = ['above', 'below', 'right', 'left'];
const POSTS = [
  { post: 22, drawback: 0 }, // a truck can pass under the sign
  { post: 34, drawback: 10 }, // clears a road that slopes
  { post: 8, drawback: 30 }, // fits on a phone
];
const SPOTS = 120;
const ROAD_MARGIN = 8;
/** Closer than this to another route, it is not clear whose sign it is. */
const SHARED_ROAD = 12;
/** Being further away than this does not make it any clearer. */
const WELL_APART = 90;

/** Picks the spot and side that cost least, where the worst thing is a sign that nobody can read. */
export function placeCallouts(journeys: Journey[], screen: Screen): Callout[] {
  const roads = journeys.map((journey) => spotsAlong(journey, screen));
  const everyRoad = roads.flat();
  const taken = [...screen.panels, ...journeys.flatMap((journey) => restSigns(journey, screen))];

  return journeys.map(({ route }, i) => {
    const otherRoads = roads.filter((_, other) => other !== i).flat();
    let best: Callout = { route, position: [0, 0], side: 'above', post: 0 };
    let bestBox: Box | undefined;
    let least = Infinity;

    for (const spot of middleOutwards(roads[i] ?? [])) {
      const distance = Math.min(
        WELL_APART,
        ...otherRoads.map(({ x, y }) => Math.hypot(x - spot.x, y - spot.y)),
      );
      SIDES.forEach((side, sideRank) => {
        for (const { post, drawback } of POSTS) {
          const box = signAt(spot, side, post);
          const hidden =
            taken.filter((other) => overlap(box, other)).length + (isOn(screen, box) ? 0 : 1);
          const cost =
            hidden * 10_000 +
            (distance < SHARED_ROAD ? 500 : WELL_APART - distance) +
            roadUnder(box, everyRoad) * 4 +
            drawback +
            sideRank * 10;
          if (cost >= least) continue;
          least = cost;
          best = { route, position: spot.point, side, post };
          bestBox = box;
        }
      });
    }

    if (bestBox) taken.push(bestBox);
    return best;
  });
}

/** The space that a sign takes up on screen. */
export function boxOf({ position, side, post }: Callout, { project }: Screen): Box {
  const [x, y] = project(position);
  return signAt({ x, y }, side, post);
}

function spotsAlong(journey: Journey, { project }: Screen): Spot[] {
  const spots = Array.from({ length: SPOTS + 1 }, (_, i) => {
    const point = pointAtShare(journey, i / SPOTS);
    const [x, y] = project(point);
    return { point, x, y };
  });
  return spots.map((spot, i) => {
    const next = spots[i + 1] ?? spot;
    return { ...spot, length: Math.hypot(next.x - spot.x, next.y - spot.y) };
  });
}

/** The middle 60% of the road, nearest to the middle first. The ends are busy with pins. */
function middleOutwards(road: Spot[]): Spot[] {
  const middle = (road.length - 1) / 2;
  return road
    .map((spot, i) => ({ spot, offset: Math.abs(i - middle) }))
    .filter(({ offset }) => offset <= middle * 0.6)
    .sort((a, b) => a.offset - b.offset)
    .map(({ spot }) => spot);
}

function restSigns({ route, points }: Journey, { project }: Screen): Box[] {
  return route.rests
    .filter(({ kind }) => kind === 'off_duty')
    .map(({ vertex }) => {
      const [x, y] = project(points[vertex] ?? [0, 0]);
      return boxAround(x, y - REST_SIGN.height, REST_SIGN.size, REST_SIGN.size);
    });
}

function signAt({ x, y }: Pick<Spot, 'x' | 'y'>, side: Side, post: number): Box {
  const { width, height } = SIGN;
  const across = side === 'left' ? -1 : side === 'right' ? 1 : 0;
  const down = side === 'above' ? -1 : side === 'below' ? 1 : 0;
  return boxAround(x + across * (post + width / 2), y + down * (post + height / 2), width, height);
}

const boxAround = (x: number, y: number, width: number, height: number): Box => ({
  left: x - width / 2,
  right: x + width / 2,
  top: y - height / 2,
  bottom: y + height / 2,
});

/** Pixels of road that a sign would cover. */
function roadUnder(box: Box, road: Spot[]): number {
  let covered = 0;
  for (const { x, y, length } of road) {
    const isUnder =
      x > box.left - ROAD_MARGIN &&
      x < box.right + ROAD_MARGIN &&
      y > box.top - ROAD_MARGIN &&
      y < box.bottom + ROAD_MARGIN;
    if (isUnder) covered += length;
  }
  return covered;
}

const isOn = ({ width, height }: Screen, box: Box) =>
  box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= height;

const overlap = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
