import { SurfaceSampler } from './surface-sampler';
import type { IndexedSurface } from './surface-sampler';
import type { Vec3 } from './geodesy';
import { buildRoadGeometry, roadRowsBetween } from './road-surface';
import type { WorldRoute } from './route';
import { RIGID_LIMIT_LON } from './drive-frame';

/** The strip's vertices for the sampler below. A 32-bit coordinate only resolves a quarter of a metre at the far end
 * of the race's frame: from the frame's line eastward they stay doubles; west of it they are the drawn ones, as ever. */
export function chainagePositions(exact: readonly number[], drawn: Float32Array, stations: ReadonlyArray<{ lon: number }>): ArrayLike<number> {
  return stations.some(s => s.lon > RIGID_LIMIT_LON) ? Float64Array.from(exact, (v, i) => stations[Math.floor(i / 6)]!.lon > RIGID_LIMIT_LON ? v : drawn[i]!) : drawn;
}

export function buildRoadChainageSampler(road: IndexedSurface, stations: readonly number[]): (position: Vec3) => number | undefined {
  if (road.positions.length !== stations.length * 6 || stations.some(s => !Number.isFinite(s))) throw new Error('Road chainage stations do not match the mesh');
  const sampler = new SurfaceSampler([road], 32);
  return ({ x, y, z }) => {
    if (!Number.isFinite(y)) return undefined;
    const hit = sampler.sample(x, z, y - 2, y + .15);
    if (!hit) return undefined;
    const i = hit.triangleIndex * 3;
    const [u, v, w] = hit.barycentric;
    // One pair of edge vertices per station; interpolation stays continuous across strip facets.
    return u * stations[Math.floor(road.indices[i]! / 2)]! + v * stations[Math.floor(road.indices[i + 1]! / 2)]! + w * stations[Math.floor(road.indices[i + 2]! / 2)]!;
  };
}

/** Length of road in one sampler of a joined route, and how far it reaches past both ends. */
const STRIP_M = 4000, STRIP_MARGIN_M = 250, STRIPS_KEPT = 12;
/**
 * The chainage of a position on the pavement of a joined route, near a chainage it is known to be close to (its
 * projection's): one strip of road at a time, made when a car first comes there.
 */
export function routeChainageSampler(route: WorldRoute): (position: Vec3, nearM: number) => number | undefined {
  const strips = new Map<number, (position: Vec3) => number | undefined>();
  return (position, nearM) => {
    if (!Number.isFinite(nearM)) return undefined;
    const key = Math.floor(Math.max(0, Math.min(route.length, nearM)) / STRIP_M);
    let strip = strips.get(key);
    if (!strip) {
      const { samples, positions, indices } = buildRoadGeometry(route, roadRowsBetween(route, key * STRIP_M - STRIP_MARGIN_M, (key + 1) * STRIP_M + STRIP_MARGIN_M));
      strip = buildRoadChainageSampler({ positions: chainagePositions(positions, new Float32Array(positions), samples), indices: new Uint32Array(indices) }, samples.map(sample => sample.chainage));
      if (strips.size >= STRIPS_KEPT) strips.delete(strips.keys().next().value!);
    } else strips.delete(key);
    strips.set(key, strip);
    return strip(position);
  };
}
