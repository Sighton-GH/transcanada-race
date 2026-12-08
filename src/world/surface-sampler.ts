import type { Vec3 } from './geodesy';

export interface IndexedSurface { positions: ArrayLike<number>; indices: ArrayLike<number> }
export interface SurfacePoint { height: number; normal: Vec3; surfaceIndex: number; triangleIndex: number; barycentric: readonly [number, number, number] }
/** Exact barycentric height on immutable, rendered triangle buffers; no raster-height substitute. */
export class SurfaceSampler {
  private buckets = new Map<string, number[]>();
  private triangles: { surfaceIndex: number; offset: number }[] = [];
  constructor(readonly surfaces: readonly IndexedSurface[], readonly cellSizeM = 128) {
    if (!Number.isFinite(cellSizeM) || cellSizeM < 1) throw new Error('Invalid surface sampler cell size');
    surfaces.forEach((surface, surfaceIndex) => {
      const { positions, indices } = surface;
      if (positions.length % 3 || indices.length % 3) throw new Error('Invalid indexed surface');
      for (let offset = 0; offset < indices.length; offset += 3) {
        const a = indices[offset]! * 3, b = indices[offset + 1]! * 3, c = indices[offset + 2]! * 3;
        if ([a, b, c].some(index => !Number.isInteger(index) || index < 0 || index + 2 >= positions.length)) throw new Error('Invalid surface triangle index');
        const minX = Math.min(positions[a]!, positions[b]!, positions[c]!), maxX = Math.max(positions[a]!, positions[b]!, positions[c]!);
        const minZ = Math.min(positions[a + 2]!, positions[b + 2]!, positions[c + 2]!), maxZ = Math.max(positions[a + 2]!, positions[b + 2]!, positions[c + 2]!);
        if (![minX, maxX, minZ, maxZ, positions[a + 1], positions[b + 1], positions[c + 1]].every(Number.isFinite)) throw new Error('Nonfinite surface coordinate');
        const id = this.triangles.length; this.triangles.push({ surfaceIndex, offset });
        for (let ix = Math.floor(minX / cellSizeM); ix <= Math.floor(maxX / cellSizeM); ix++) for (let iz = Math.floor(minZ / cellSizeM); iz <= Math.floor(maxZ / cellSizeM); iz++) {
          const key = `${ix},${iz}`, bucket = this.buckets.get(key) ?? []; bucket.push(id); this.buckets.set(key, bucket);
        }
      }
    });
  }
  sampleHeight(x: number, z: number): number | undefined { return this.sample(x, z)?.height; }
  sample(x: number, z: number, minHeight = -Infinity, maxHeight = Infinity): SurfacePoint | undefined {
    if (![x, z].every(Number.isFinite)) return undefined;
    let result: SurfacePoint | undefined;
    for (const id of this.buckets.get(`${Math.floor(x / this.cellSizeM)},${Math.floor(z / this.cellSizeM)}`) ?? []) {
      const entry = this.triangles[id]!, surface = this.surfaces[entry.surfaceIndex]!, p = surface.positions, indices = surface.indices;
      const a = indices[entry.offset]! * 3, b = indices[entry.offset + 1]! * 3, c = indices[entry.offset + 2]! * 3;
      const denominator = (p[b + 2]! - p[c + 2]!) * (p[a]! - p[c]!) + (p[c]! - p[b]!) * (p[a + 2]! - p[c + 2]!);
      if (Math.abs(denominator) < 1e-10) continue;
      const u = ((p[b + 2]! - p[c + 2]!) * (x - p[c]!) + (p[c]! - p[b]!) * (z - p[c + 2]!)) / denominator;
      const v = ((p[c + 2]! - p[a + 2]!) * (x - p[c]!) + (p[a]! - p[c]!) * (z - p[c + 2]!)) / denominator;
      const w = 1 - u - v;
      if (Math.min(u, v, w) < -1e-7) continue;
      const height = u * p[a + 1]! + v * p[b + 1]! + w * p[c + 1]!;
      if (height < minHeight || height > maxHeight || (result && result.height >= height)) continue;
      const ax = p[b]! - p[a]!, ay = p[b + 1]! - p[a + 1]!, az = p[b + 2]! - p[a + 2]!;
      const bx = p[c]! - p[a]!, by = p[c + 1]! - p[a + 1]!, bz = p[c + 2]! - p[a + 2]!;
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, length = Math.hypot(nx, ny, nz);
      result = { height, normal: { x: nx / length, y: ny / length, z: nz / length }, surfaceIndex: entry.surfaceIndex, triangleIndex: entry.offset / 3, barycentric: [u, v, w] };
    }
    return result;
  }
}

export function mergeSurfaces(surfaces: readonly IndexedSurface[]): { positions: Float32Array; indices: Uint32Array } {
  const positions = new Float32Array(surfaces.reduce((sum, surface) => sum + surface.positions.length, 0));
  const indices = new Uint32Array(surfaces.reduce((sum, surface) => sum + surface.indices.length, 0));
  let positionOffset = 0, indexOffset = 0;
  for (const surface of surfaces) {
    positions.set(surface.positions, positionOffset);
    for (let i = 0; i < surface.indices.length; i++) indices[indexOffset + i] = surface.indices[i]! + positionOffset / 3;
    positionOffset += surface.positions.length; indexOffset += surface.indices.length;
  }
  return { positions, indices };
}
