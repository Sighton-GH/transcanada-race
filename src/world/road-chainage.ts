import { SurfaceSampler } from './surface-sampler';
import type { IndexedSurface } from './surface-sampler';
import type { Vec3 } from './geodesy';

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
