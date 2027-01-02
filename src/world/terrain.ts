import { fetchVerifiedJson, loadWorldManifest, validateWorldManifest } from './route';
import type { DevelopmentWorld, WorldManifest } from './route';
import { assertGeodetic } from './geodesy';
import { cacheCreekJoinSampler } from './cache-creek-join-sampler';
import type { Geodetic } from './geodesy';
export interface TerrainPackage {
  schemaVersion: 1;
  id: string;
  sourceId: string;
  origin: Geodetic;
  columns: number;
  rows: number;
  positions: number[];
  waterLevelLocal: number;
  heightDatum: string;
  nativeResolutionMetres: number;
  renderGridSpacingMetres: number[];
  /** Source-sampled near-road ground at exact adaptive mesh vertices, in this frame. */
  corridorGround?: { sourceId: string; points: number[] };
}
function denseFiniteElements(values: readonly number[]): boolean {
  for (let i = 0; i < values.length; i++) if (!Object.hasOwn(values, i) || !Number.isFinite(values[i])) return false;
  return true;
}
/** Terrain sampler uses the same vertices as the rendered mesh, including diagonal triangles. */
export class TerrainGrid {
  readonly positions: number[];
  readonly columns: number;
  readonly rows: number;
  readonly waterLevelLocal: number;
  private readonly corridorGround = new Map<string, number>();
  private readonly joinGround?: (x: number, z: number, base: number) => number;
  constructor(readonly data: TerrainPackage) {
    const columns = data.columns, rows = data.rows;
    if (data.schemaVersion !== 1 || !Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || rows < 2 || columns > 1024 || rows > 1024) throw new Error('Invalid terrain package');
    const positions = data.positions;
    const validPositions = Array.isArray(positions) && positions.length === columns * rows * 3 && denseFiniteElements(positions);
    const validNativeResolution = Number.isFinite(data.nativeResolutionMetres) && data.nativeResolutionMetres > 0;
    const validSpacing = Array.isArray(data.renderGridSpacingMetres) && data.renderGridSpacingMetres.length === 2 && denseFiniteElements(data.renderGridSpacingMetres) && data.renderGridSpacingMetres[0]! > 0 && data.renderGridSpacingMetres[1]! > 0;
    if (!validPositions || !Number.isFinite(data.waterLevelLocal) || !validNativeResolution || !validSpacing) throw new Error('Invalid terrain package');
    assertGeodetic(data.origin);
    this.joinGround = cacheCreekJoinSampler(data.id, data.sourceId, data.origin);
    this.columns = columns; this.rows = rows; this.positions = positions; this.waterLevelLocal = data.waterLevelLocal;
    if (data.corridorGround !== undefined) {
      const ground = data.corridorGround;
      if (ground === null || typeof ground !== 'object' || typeof ground.sourceId !== 'string' || ground.sourceId.length === 0 || !Array.isArray(ground.points) || ground.points.length % 3 !== 0 || ground.points.length > 1_500_000) throw new Error('Invalid source corridor ground');
      for (let i = 0; i < ground.points.length; i += 3) {
        if (!Object.hasOwn(ground.points, i) || !Object.hasOwn(ground.points, i + 1) || !Object.hasOwn(ground.points, i + 2) || !Number.isFinite(ground.points[i]) || !Number.isFinite(ground.points[i + 1]) || !Number.isFinite(ground.points[i + 2])) throw new Error('Invalid source corridor ground');
        const key = this.corridorKey(ground.points[i]!, ground.points[i + 2]!), height = ground.points[i + 1]!;
        const previous = this.corridorGround.get(key);
        if (previous !== undefined && Math.abs(previous - height) > .000001) throw new Error('Conflicting source corridor ground samples');
        this.corridorGround.set(key, height);
      }
    }
  }
  private corridorKey(x: number, z: number): string { return `${x.toFixed(3)},${z.toFixed(3)}`; }
  /** No extrapolation: unsampled vertices retain the declared coarser source grid. */
  sourceCorridorHeight(x: number, z: number): number | undefined {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return undefined;
    return this.corridorGround.get(this.corridorKey(x, z));
  }
  sampleHeight(x: number, z: number): number | undefined {
    if (![x, z].every(Number.isFinite)) return undefined;
    const p = this.positions, last = (this.rows * this.columns - 1) * 3;
    const ax = p[0]!, az = p[2]!;
    const ux = (p[(this.columns - 1) * 3]! - ax) / (this.columns - 1), uz = (p[(this.columns - 1) * 3 + 2]! - az) / (this.columns - 1);
    const vx = (p[last]! - p[(this.columns - 1) * 3]!) / (this.rows - 1), vz = (p[last + 2]! - p[(this.columns - 1) * 3 + 2]!) / (this.rows - 1);
    const det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-8) throw new Error('Degenerate terrain grid');
    const col = Math.floor(((x - ax) * vz - (z - az) * vx) / det), row = Math.floor((ux * (z - az) - uz * (x - ax)) / det);
    for (let j = Math.max(0, row - 1); j <= Math.min(this.rows - 2, row + 1); j++) {
      for (let i = Math.max(0, col - 1); i <= Math.min(this.columns - 2, col + 1); i++) {
        const a = (j * this.columns + i) * 3, b = a + 3, c = a + this.columns * 3, d = c + 3;
        // Triangles (a,c,b) and (b,c,d), the same diagonal used by the terrain builder.
        const y = this.triangleHeight(x, z, a, c, b) ?? this.triangleHeight(x, z, b, c, d);
        if (y !== undefined) return this.joinGround?.(x, z, y) ?? y;
      }
    }
    return undefined;
  }
  private triangleHeight(x: number, z: number, a: number, b: number, c: number): number | undefined {
    const p = this.positions;
    const den = (p[b + 2]! - p[c + 2]!) * (p[a]! - p[c]!) + (p[c]! - p[b]!) * (p[a + 2]! - p[c + 2]!);
    if (Math.abs(den) < 1e-10) return undefined;
    const u = ((p[b + 2]! - p[c + 2]!) * (x - p[c]!) + (p[c]! - p[b]!) * (z - p[c + 2]!)) / den;
    const v = ((p[c + 2]! - p[a + 2]!) * (x - p[c]!) + (p[a]! - p[c]!) * (z - p[c + 2]!)) / den;
    const w = 1 - u - v;
    return u >= -1e-8 && v >= -1e-8 && w >= -1e-8 ? u * p[a + 1]! + v * p[b + 1]! + w * p[c + 1]! : undefined;
  }
}
export async function loadWorldTerrain(fetcher: typeof fetch = fetch, manifest?: WorldManifest, development?: DevelopmentWorld): Promise<TerrainGrid> {
  const m = manifest ?? (await loadWorldManifest(fetcher, development));
  validateWorldManifest(m, development);
  if (!m.terrain) throw new Error('Terrain coverage unavailable');
  return new TerrainGrid(await fetchVerifiedJson<TerrainPackage>(m.terrain, fetcher));
}
