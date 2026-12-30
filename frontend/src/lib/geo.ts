/** `[longitude, latitude]`, the order that GeoJSON and MapLibre use. */
export type LonLat = [number, number];

const EARTH_MILES = 2 * Math.PI * 3958.7613;

export function decodePolyline(encoded: string, precision = 5): LonLat[] {
  const scale = 10 ** precision;
  const points: LonLat[] = [];
  let position = 0;
  let lat = 0;
  let lon = 0;

  const readDelta = () => {
    let value = 0;
    let shift = 0;
    let chunk: number;
    do {
      chunk = encoded.charCodeAt(position++) - 63;
      value |= (chunk & 0x1f) << shift;
      shift += 5;
    } while (chunk >= 0x20);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };

  while (position < encoded.length) {
    lat += readDelta();
    lon += readDelta();
    points.push([lon / scale, lat / scale]);
  }
  return points;
}

/** Position on the unit square that the map is drawn on. */
export function toMercator([lon, lat]: LonLat): [number, number] {
  const radians = (lat * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2];
}

/** How many miles the width of the unit square stands for at this height on it. */
export function mercatorWidthMiles(y: number): number {
  return EARTH_MILES / Math.cosh(Math.PI * (1 - 2 * y));
}

export function interpolate(a: LonLat, b: LonLat, share: number): LonLat {
  return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
}

/** `[west, south, east, north]` */
export function boundsOf(points: Iterable<LonLat>): [number, number, number, number] {
  let [west, south, east, north] = [180, 90, -180, -90];
  for (const [lon, lat] of points) {
    west = Math.min(west, lon);
    south = Math.min(south, lat);
    east = Math.max(east, lon);
    north = Math.max(north, lat);
  }
  return [west, south, east, north];
}
