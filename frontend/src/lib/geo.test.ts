import { expect, test } from 'vitest';

import { boundsOf, decodePolyline, mercatorWidthMiles, toMercator } from './geo';

test('decodes the published polyline example', () => {
  // https://developers.google.com/maps/documentation/utilities/polylinealgorithm
  expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([
    [-120.2, 38.5],
    [-120.95, 40.7],
    [-126.453, 43.252],
  ]);
});

test('puts places on the map square', () => {
  expect(toMercator([0, 0])).toEqual([0.5, 0.5]);
  expect(toMercator([-180, 85.0511287798]).map(Math.round)).toEqual([0, 0]);
});

test('a mile covers more of the map further north', () => {
  const [, equator] = toMercator([0, 0]);
  const [, north] = toMercator([0, 60]);
  expect(mercatorWidthMiles(equator)).toBeCloseTo(24_873.6, 0);
  expect(mercatorWidthMiles(north) / mercatorWidthMiles(equator)).toBeCloseTo(0.5, 5);
});

test('finds the box around a set of points', () => {
  expect(
    boundsOf([
      [-100, 40],
      [-90, 35],
      [-95, 42],
    ]),
  ).toEqual([-100, 35, -90, 42]);
});
