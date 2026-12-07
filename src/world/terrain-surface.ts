import type { RouteSample } from './route';
import type { TerrainGrid } from './terrain';
import type { Vec3 } from './geodesy';

export interface TerrainGeometry {
  positions: number[]; indices: number[]; uvs: number[]; colors: number[];
  reconstruction: { refinedCells: number; refinedVertices: number; sourceHeightVertices: number; maxRefinedSpacingM: number };
}
export interface TerrainGeometryOptions { onRefinedVertex?: (vertex: Vec3) => void }
interface RoadDistance { distance: number; height: number; halfWidth: number }
const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));

/** Render and collision use this same deterministic reconstruction.
 * Coarse source terrain is unchanged outside the road corridor. Near the road,
 * cells are locally subdivided and cut below the source road surface. Merely
 * blending coarse cell corners cannot prevent terrain triangles burying a road.
 */
export function buildTerrainGeometry(terrainGrid: TerrainGrid, roadSamples: readonly RouteSample[], options: TerrainGeometryOptions = {}): TerrainGeometry {
  const native = terrainGrid.positions, positions = [...native], indices: number[] = [], uvs: number[] = [], colors: number[] = [];
  const reconstruction = { refinedCells: 0, refinedVertices: 0, sourceHeightVertices: 0, maxRefinedSpacingM: 0 };
  const spatial = new Map<string, number[]>();
  for (let i = 1; i < roadSamples.length; i++) {
    const a = roadSamples[i - 1]!, b = roadSamples[i]!;
    const key = `${Math.floor((a.x + b.x) / 320)},${Math.floor((a.z + b.z) / 320)}`;
    const bucket = spatial.get(key) ?? []; bucket.push(i); spatial.set(key, bucket);
  }
  function roadAt(x: number, z: number): RoadDistance {
    let distance = Infinity, height = 0, halfWidth = 0;
    const gx = Math.floor(x / 160), gz = Math.floor(z / 160);
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
      for (const i of spatial.get(`${gx + ix},${gz + iz}`) ?? []) {
        const a = roadSamples[i - 1]!, b = roadSamples[i]!, dx = b.x - a.x, dz = b.z - a.z;
        const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / Math.max(.000001, dx * dx + dz * dz), 0, 1);
        const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
        if (d < distance) { distance = d; height = a.y + (b.y - a.y) * t; halfWidth = (a.width + (b.width - a.width) * t) / 2; }
      }
    }
    return { distance, height, halfWidth };
  }
  function attributes(x: number, y: number, z: number): void {
    const color = y > 650 ? [.50, .52, .48] : y > 270 ? [.34, .44, .32] : [.41, .48, .31];
    colors.push(color[0]!, color[1]!, color[2]!, 1); uvs.push(x / 600, z / 600);
  }
  for (let i = 0; i < native.length; i += 3) attributes(native[i]!, native[i + 1]!, native[i + 2]!);
  let largestCellEdge = 0, largestCellDiagonal = 0;
  for (let row = 0; row < terrainGrid.rows - 1; row++) for (let col = 0; col < terrainGrid.columns - 1; col++) {
    const a = (row * terrainGrid.columns + col) * 3, b = a + 3, c = a + terrainGrid.columns * 3, d = c + 3;
    largestCellEdge = Math.max(largestCellEdge, Math.hypot(native[b]! - native[a]!, native[b + 2]! - native[a + 2]!), Math.hypot(native[c]! - native[a]!, native[c + 2]! - native[a + 2]!));
    largestCellDiagonal = Math.max(largestCellDiagonal, Math.hypot(native[d]! - native[a]!, native[d + 2]! - native[a + 2]!));
  }
  const subdivisions = Math.max(1, Math.ceil(largestCellEdge / 8));
  const fullCutPadding = largestCellDiagonal / subdivisions + 1;
  const shoulderTransitionM = 20;
  reconstruction.maxRefinedSpacingM = largestCellEdge / subdivisions;
  function cutHeight(x: number, z: number, originalY: number, sourceY?: number): number {
    const road = roadAt(x, z), fullCutRadius = road.halfWidth + fullCutPadding;
    const t = clamp((road.distance - fullCutRadius) / shoulderTransitionM, 0, 1);
    const blend = 1 - t * t * (3 - 2 * t);
    if (blend === 0) return originalY;
    // Source refinement fades to the unchanged coarse surface before the adaptive
    // cell boundary. A hard source-height switch would leave visible/collidable seams.
    const rawY = sourceY === undefined ? originalY : sourceY * blend + originalY * (1 - blend);
    return Math.min(rawY, road.height - .8) * blend + rawY * (1 - blend);
  }
  for (let row = 0; row < terrainGrid.rows - 1; row++) for (let col = 0; col < terrainGrid.columns - 1; col++) {
    const ai = row * terrainGrid.columns + col, bi = ai + 1, ci = ai + terrainGrid.columns, di = ci + 1;
    const a = ai * 3, b = bi * 3, c = ci * 3, d = di * 3;
    const midX = (native[a]! + native[b]! + native[c]! + native[d]!) / 4;
    const midZ = (native[a + 2]! + native[b + 2]! + native[c + 2]! + native[d + 2]!) / 4;
    const nearby = roadAt(midX, midZ);
    if (nearby.distance > nearby.halfWidth + fullCutPadding + shoulderTransitionM + largestCellDiagonal / 2 + 1) {
      indices.push(ai, ci, bi, bi, ci, di); continue;
    }
    reconstruction.refinedCells++;
    const base = positions.length / 3;
    for (let iy = 0; iy <= subdivisions; iy++) for (let ix = 0; ix <= subdivisions; ix++) {
      const u = ix / subdivisions, v = iy / subdivisions;
      const interpolate = (axis: number) => u + v <= 1
        ? native[a + axis]! + u * (native[b + axis]! - native[a + axis]!) + v * (native[c + axis]! - native[a + axis]!)
        : native[d + axis]! + (1 - u) * (native[c + axis]! - native[d + axis]!) + (1 - v) * (native[b + axis]! - native[d + axis]!);
      const x = interpolate(0), z = interpolate(2), originalY = interpolate(1);
      options.onRefinedVertex?.({ x, y: originalY, z });
      const sourceY = terrainGrid.sourceCorridorHeight(x, z);
      if (sourceY !== undefined) reconstruction.sourceHeightVertices++;
      const y = cutHeight(x, z, originalY, sourceY);
      positions.push(x, y, z); attributes(x, y, z); reconstruction.refinedVertices++;
    }
    for (let iy = 0; iy < subdivisions; iy++) for (let ix = 0; ix < subdivisions; ix++) {
      const p = base + iy * (subdivisions + 1) + ix, q = p + 1, r = p + subdivisions + 1, s = r + 1;
      indices.push(p, r, q, q, r, s);
    }
  }
  return { positions, indices, uvs, colors, reconstruction };
}

export function buildTerrainSurface(terrainGrid: TerrainGrid, roadSamples: readonly RouteSample[]): { positions: Float32Array; indices: Uint32Array } {
  const geometry = buildTerrainGeometry(terrainGrid, roadSamples);
  return { positions: new Float32Array(geometry.positions), indices: new Uint32Array(geometry.indices) };
}
