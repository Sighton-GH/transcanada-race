import type { RouteSample, WorldRoute } from './route';

export const ROAD_SURFACE_RISE_M = .12;
export interface RoadGeometry {
  samples: RouteSample[];
  positions: number[];
  indices: number[];
  uvs: number[];
}

/** Exact road strip shared by visual construction and headless collision audits.
 * Width/elevation confidence remains that of the source route package.
 */
export function buildRoadGeometry(route: WorldRoute): RoadGeometry {
  const samples: RouteSample[] = [];
  const approach = route.data.startApproach?.map(point => ({ ...point, ...route.frame.toLocal(point) })) ?? [];
  for (let i = 0; i < approach.length - 1; i++) {
    const point = approach[i]!, next = approach[i + 1]!;
    const dx = next.x - point.x, dz = next.z - point.z;
    samples.push({ ...point, heading: Math.atan2(dx, dz), grade: (next.y - point.y) / Math.max(.001, Math.hypot(dx, dz)) });
  }
  // Canonical chainage still starts at zero. Source approach is only starting-grid support.
  for (let s = 0; s < route.length; s += 8) samples.push(route.sample(s));
  samples.push(route.sample(route.length));
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i]!, nx = Math.cos(p.heading), nz = -Math.sin(p.heading);
    for (const side of [-1, 1]) {
      positions.push(p.x + nx * p.width / 2 * side, p.y + ROAD_SURFACE_RISE_M, p.z + nz * p.width / 2 * side);
      uvs.push(side === -1 ? 0 : p.width / 3, p.chainage / 3);
    }
    if (i > 0) {
      const a = (i - 1) * 2, b = a + 1, c = i * 2, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  return { samples, positions, indices, uvs };
}

export function buildRoadSurface(route: WorldRoute): { positions: Float32Array; indices: Uint32Array } {
  const geometry = buildRoadGeometry(route);
  return { positions: new Float32Array(geometry.positions), indices: new Uint32Array(geometry.indices) };
}
