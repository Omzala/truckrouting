import { describe, expect, test } from 'vitest';

import type { LonLat } from '../lib/geo';
import { pointAtShare, type Journey } from '../lib/journey';
import { sampleRoute } from '../test/sampleRoute';
import { boxOf, placeCallouts, type Box, type Screen } from './callouts';
import { roadAt } from './tripLayers';

/** A road through these points. The tests use pixels in place of longitude and latitude. */
function road(id: string, ...points: LonLat[]): Journey {
  const distances = new Float64Array(points.length);
  points.forEach(([x, y], i) => {
    const [fromX, fromY] = points[i - 1] ?? [x, y];
    distances[i] = (distances[i - 1] ?? 0) + Math.hypot(x - fromX, y - fromY);
  });
  return { route: { ...sampleRoute(), id, rests: [] }, points, distances, knots: [] };
}

const START: LonLat = [60, 350];
const END: LonLat = [940, 350];
const THREE_ROADS = [
  road('A', START, END),
  road('B', START, [500, 160], END),
  road('C', START, [500, 540], END),
];
const LEGEND: Box = { left: 0, right: 1000, top: 0, bottom: 150 };

const screen = (panels: Box[] = []): Screen => ({
  width: 1000,
  height: 700,
  project: (point) => point,
  panels,
});
const areApart = (a: Box, b: Box) =>
  a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

describe('signs with the travel times', () => {
  test.each([
    { name: 'on an empty map', panels: [] },
    { name: 'next to a legend', panels: [LEGEND] },
  ])('cover no road, panel or other sign $name', ({ panels }) => {
    const signs = placeCallouts(THREE_ROADS, screen(panels)).map((sign) => boxOf(sign, screen()));
    signs.forEach((sign, i) => {
      for (const other of [...signs.slice(i + 1), ...panels]) {
        expect(areApart(sign, other)).toBe(true);
      }
      for (const journey of THREE_ROADS) {
        for (let share = 0; share <= 1; share += 0.002) {
          const [x, y] = pointAtShare(journey, share);
          expect(areApart(sign, { left: x, right: x, top: y, bottom: y })).toBe(true);
        }
      }
    });
  });

  test('leave a truck room to pass between the sign and the road', () => {
    const truck = 36;
    for (const { post } of placeCallouts(THREE_ROADS, screen())) {
      expect(post).toBeGreaterThan(truck / 2);
    }
  });

  test('stand where their route is the only one', () => {
    const shared: LonLat[] = [START, [600, 350]];
    const signs = placeCallouts(
      [road('A', ...shared, [760, 200], [940, 200]), road('B', ...shared, [760, 500], [940, 500])],
      screen(),
    );
    for (const { position } of signs) expect(position[0]).toBeGreaterThan(660);
  });

  test('stay on a screen that is too small to place them well', () => {
    const phone = { ...screen(), width: 390, height: 120 };
    const roads = [road('A', [50, 50], [340, 50]), road('B', [50, 70], [340, 70])];
    for (const sign of placeCallouts(roads, phone)) {
      const box = boxOf(sign, phone);
      expect(Math.min(box.left, box.top)).toBeGreaterThanOrEqual(0);
      expect([box.right <= phone.width, box.bottom <= phone.height]).toEqual([true, true]);
    }
  });
});

describe('the side of the road for an arrival time', () => {
  test.each<[string, LonLat, string]>([
    ['east', [10, 0], 'flat'],
    ['west', [-10, 0], 'flat'],
    ['north', [0, 10], 'steep'],
    ['northeast', [10, 10], 'rising'],
    ['southwest', [-10, -10], 'rising'],
    ['southeast', [10, -10], 'falling'],
  ])('depends on the road, here going %s', (_, [x, y], shape) => {
    expect(roadAt(road('A', [0, 0], [x / 2, y / 2], [x, y]), 1)).toBe(shape);
  });

  test('is clear of the truck at the start and of the pin at the end', () => {
    const north = road('A', [0, 0], [0, 5], [0, 10]);
    expect([roadAt(north, 0), roadAt(north, 2)]).toEqual(['leaves-up', 'arrives-from-below']);
    const south = road('A', [0, 10], [0, 5], [0, 0]);
    expect([roadAt(south, 0), roadAt(south, 2)]).toEqual(['leaves-down', 'arrives-from-above']);
  });
});
