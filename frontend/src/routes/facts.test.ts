import { expect, test } from 'vitest';

import type { Checkpoint, Route, TripPlan } from '../api/types';
import { sampleRoute } from '../test/sampleRoute';
import { bestOf, compareRoutes } from './facts';

const FUEL = { milesPerGallon: 6.5, dieselPrice: 4.71 };

function factsOf(...routes: Partial<Route>[]) {
  const facts = compareRoutes({ routes: routes.map(sampleRoute) } as TripPlan, FUEL);
  return Object.fromEntries(facts.map((fact) => [fact.name, fact]));
}

const withWeather = (change: Partial<Checkpoint['weather']>): Partial<Route> => ({
  checkpoints: sampleRoute().checkpoints.map((point, i) =>
    i === 2 ? { ...point, weather: { ...point.weather, ...change } } : point,
  ),
});

test('compares what the ranking does not weigh, and marks the better one', () => {
  const {
    Diesel,
    'Strongest gust': gust,
    Coldest,
  } = factsOf({ miles: 650, ...withWeather({ gust_mph: 51, temperature_f: 12 }) }, { miles: 1300 });
  expect(Diesel?.values.map((value) => value && Diesel.format(value))).toEqual(['$471', '$942']);
  expect(Diesel && bestOf(Diesel)).toBe(0);
  expect(gust?.values).toEqual([51, 10]); // where no gusts are forecast, the wind itself
  expect(gust && bestOf(gust)).toBe(1);
  expect(Coldest?.values).toEqual([12, 30]);
  expect(Coldest && bestOf(Coldest)).toBe(1); // warmer is better
});

test('time in the dark leaves out the hours that are slept', () => {
  const nights = [{ from_seconds: 3600, to_seconds: 4 * 3600 }];
  const { 'Driving in the dark': dark } = factsOf({ nights }); // with a rest from hour 2 to 3
  expect(dark?.values).toEqual([2 * 3600]);
});

test('leaves out what no service says, and marks nothing where all are the same', () => {
  const facts = factsOf({}, {});
  expect(facts['Highest point']).toBeUndefined();
  expect(facts.Distance && bestOf(facts.Distance)).toBeNull();
});
