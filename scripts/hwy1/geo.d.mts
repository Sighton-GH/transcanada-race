// Types for scripts/hwy1/geo.mjs, as far as the tests use it.
export function geodeticToEcef(lon: number, lat: number, height: number): [number, number, number];
export class LocalFrame {
  constructor(origin: { lon: number; lat: number; height: number });
  readonly origin: { lon: number; lat: number; height: number };
  fromEcef(p: readonly [number, number, number]): [number, number, number];
  toEcef(p: readonly [number, number, number]): [number, number, number];
  toLocal(lon: number, lat: number, height: number): [number, number, number];
}
export function geodesicDistance(lon1: number, lat1: number, lon2: number, lat2: number): number;
