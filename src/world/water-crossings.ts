import type { WaterCrossing, WaterTone } from './corridor-spec';
import type { LocalFrame, Vec3 } from './geodesy';
import { corridorData,otherWater } from './generated/active-inventory';
import { HOPE_ROUTE_ID } from './highway-lanes';
import type { WorldRoute } from './route';
import {cableSupportedSpans} from './highway-structures';

/** A surface in tile-anchored coordinates: local position = vertex + anchor. */
export interface WaterSurface { tone: WaterTone; positions: Float32Array; indices: Uint32Array; uvs: number[] }

/** How far the water plane reaches past each end of the bridge, along the road. */
export const WATER_PLANE_PAD_M = 300;
/** Carved river beds lie this far below the water surface. */
export const RIVERBED_DEPTH_M = 1.2;
/** Terrain this close to the road outside a bridge is never carved (embankments stay). */
export const ROAD_KEEP_CLEAR_M = 40;
const GRID_STEP_M = 90;
const EARTH_RADIUS_M = 6371008.8;

/** The water crossings of a route, from its corridor data file (none for other routes). */
export function waterCrossingsFor(routeId: string): readonly WaterCrossing[] {
  return routeId === HOPE_ROUTE_ID ? corridorData.waterCrossings : otherWater[routeId]??[];
}

/** A crossing's level water surface in game coordinates: a plane through `origin` with unit
 * `up`, plus the road direction at the water so points can be measured along and across it. */
export interface WaterPlane {
  crossing: WaterCrossing;
  origin: Vec3;
  up: Vec3;
  /** Road heading at the water (atan2(dx, dz)). */
  heading: number;
  /** Chainage of `origin`. */
  chainage: number;
}

export function waterPlane(crossing: WaterCrossing, route: WorldRoute, frame: LocalFrame): WaterPlane {
  const chainage = (crossing.waterFromM + crossing.waterToM) / 2;
  const sample = route.sample(chainage);
  const height = crossing.levelCGVD2013M + crossing.geoidM;
  const origin = frame.toLocal({ lat: sample.lat, lon: sample.lon, height });
  const above = frame.toLocal({ lat: sample.lat, lon: sample.lon, height: height + 1 });
  const up = { x: above.x - origin.x, y: above.y - origin.y, z: above.z - origin.z };
  return { crossing, origin, up, heading: sample.heading, chainage };
}

/** Along-road (u) and across-road (v, positive right) offsets from the plane origin, and the
 * water height there (game metres), including the fall of the Earth's surface. */
export function planeCoordinates(plane: WaterPlane, x: number, z: number): { u: number; v: number; y: number } {
  const dx = x - plane.origin.x, dz = z - plane.origin.z, s = Math.sin(plane.heading), c = Math.cos(plane.heading);
  const u = dx * s + dz * c, v = dx * c - dz * s;
  const y = plane.origin.y - (plane.up.x * dx + plane.up.z * dz) / plane.up.y - (dx * dx + dz * dz) / (2 * EARTH_RADIUS_M);
  return { u, v, y };
}

/** Along-road extent of the water plane, relative to its origin. */
function planeSpan(plane: WaterPlane): [number, number] {
  return [plane.crossing.fromM - plane.chainage - WATER_PLANE_PAD_M, plane.crossing.toM - plane.chainage + WATER_PLANE_PAD_M];
}

/** Water surfaces whose water midpoint lies in [start, end), in tile-anchored coordinates.
 * Visual only: nothing collides with water. The terrain decides the shoreline. */
export function waterSurfacesForTile(crossings: readonly WaterCrossing[], interval: readonly [number, number], route: WorldRoute, frame: LocalFrame, anchor: Readonly<Vec3>): WaterSurface[] {
  const out: WaterSurface[] = [];
  for (const crossing of crossings) {
    const middle = (crossing.waterFromM + crossing.waterToM) / 2;
    if (middle < interval[0] || middle >= interval[1]) continue;
    const plane = waterPlane(crossing, route, frame), [u0, u1] = planeSpan(plane), w = crossing.halfWidthM;
    const nu = Math.max(1, Math.ceil((u1 - u0) / GRID_STEP_M)), nv = Math.max(1, Math.ceil(2 * w / GRID_STEP_M));
    const s = Math.sin(plane.heading), c = Math.cos(plane.heading);
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = u0 + (u1 - u0) * i / nu, v = -w + 2 * w * j / nv;
      const x = plane.origin.x + u * s + v * c, z = plane.origin.z + u * c - v * s;
      positions.push(x - anchor.x, planeCoordinates(plane, x, z).y - anchor.y, z - anchor.z);
      uvs.push(x / 8, z / 8);
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j, b = a + 1, d = a + nv + 1, e = d + 1;
      // Upward-facing (same winding as the right-hand earthwork skirt).
      indices.push(a, d, b, b, d, e);
    }
    out.push({ tone: crossing.tone, positions: Float32Array.from(positions), indices: Uint32Array.from(indices), uvs });
  }
  return out;
}

/**
 * Cuts river beds below the water surface. The 30 m terrain model flattens large rivers and
 * the sea to roughly their surface and smooths small ravines away, so terrain inside a
 * crossing's water span (along the road) and within its half width that lies less than
 * `carveM` above the water is lowered to RIVERBED_DEPTH_M below it. Ground beside the road
 * beyond the bridge ends is never touched. Returns the number of vertices lowered.
 */
export function carveRiverbeds(positions: Float32Array, anchor: Readonly<Vec3>, crossings: readonly WaterCrossing[], route: WorldRoute, frame: LocalFrame, interval: readonly [number, number]): number {
  let lowered = 0;
  const middle = (interval[0] + interval[1]) / 2, radius = (interval[1] - interval[0]) / 2 + 400;
  for (const crossing of crossings) {
    if (crossing.toM + crossing.halfWidthM < interval[0] - 400 || crossing.fromM - crossing.halfWidthM > interval[1] + 400) continue;
    const plane = waterPlane(crossing, route, frame);
    const u0 = crossing.waterFromM - plane.chainage, u1 = crossing.waterToM - plane.chainage;
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i]! + anchor.x, y = positions[i + 1]! + anchor.y, z = positions[i + 2]! + anchor.z;
      const p = planeCoordinates(plane, x, z);
      if (p.u < u0 || p.u > u1 || Math.abs(p.v) > crossing.halfWidthM || y > p.y + crossing.carveM) continue;
      const bed = p.y - RIVERBED_DEPTH_M;
      if (y <= bed) continue;
      const projection = route.project(x, z, middle, radius);
      const onBridge = projection.chainage >= crossing.fromM && projection.chainage <= crossing.toM;
      if (!onBridge && projection.distance < projection.sample.width / 2 + ROAD_KEEP_CLEAR_M) continue;
      positions[i + 1] = bed - anchor.y;
      lowered++;
    }
  }
  return lowered;
}

/** Spans of bridge deck kept free of piers (main navigation spans), as chainage ranges. */
export function clearSpans(crossings: readonly WaterCrossing[],route?:Pick<WorldRoute,'id'>): Array<readonly [number, number]> {
  const supported=route?cableSupportedSpans(route):[];
  return crossings.filter(c => c.clearSpanM).map(c => {
    // A cable-stayed signature supports its side spans too. Use the same
    // source-based tower positions as the visible structure and collectors.
    const cable=supported.find(([a,b])=>a>=c.fromM&&b<=c.toM);
    if(cable)return cable;
    const middle = (c.waterFromM + c.waterToM) / 2, half = c.clearSpanM! / 2;
    return [Math.max(c.fromM, middle - half), Math.min(c.toM, middle + half)] as const;
  });
}
