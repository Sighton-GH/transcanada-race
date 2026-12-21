// Types for scripts/osm/roadside-common.mjs, so the tests can call it with checking.
/* eslint-disable @typescript-eslint/no-explicit-any */
export const ROOT: string;
export const DEFAULT_CONFIG: string;
export function loadJson(path: string): any;
export function nad83csrsToWgs84(lon: number, lat: number): { lon: number; lat: number };
export function metresPerDegree(lat: number): { lon: number; lat: number };
export class RouteLine {
  constructor(route: any);
  readonly length: number;
  at(chainage: number): { chainage: number; lat: number; lon: number; width: number; heading: number };
  offset(chainage: number, lateralM: number): { lon: number; lat: number };
  polyline(fromM: number, toM: number, stepM: number): { lat: number; lon: number }[];
}
export class RouteProjector {
  constructor(line: RouteLine, stepM?: number);
  project(lon: number, lat: number): { chainage: number; lateral: number; distance: number } | null;
}
