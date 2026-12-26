/**
 * Lakes, rivers and the sea of the sections beyond Banff, from the water file beside a section's
 * route package (scripts/section-water.mjs, SectionWaterFile in section-registry.ts).
 *
 * The file says which 10 m squares are water and how high it stands. The ground of a tile
 * (corridor-ground.ts) is shaped to it before the road is laid on: below the level inside, a
 * little above it along the shore. Whatever the road asks of the ground still comes on top, so an
 * embankment through a lake stands in the water and a river runs on under a bridge. The surface
 * itself is made of the ground's own cells that reach under water, laid flat at the level: it ends
 * inside the shore wherever that comes out, neighbouring tiles share it along the same edges, and
 * it is never wider than the ground around it. Drawn only; nothing collides with water.
 */
import type { LocalFrame, Vec3 } from './geodesy';
import { sectionWater, type SectionWaterFile, type WaterBodyTone } from './section-registry';

/** The bed lies this far below the surface away from the shore. */
export const WATER_BED_M = 1.2;
/** Ground beside the water stands up to this much above it, one step from the shore. */
const SHORE_RISE_M = .4;
/** Looks in the order their numbers stand for. */
export const WATER_TONES: readonly WaterBodyTone[] = ['clear', 'silty', 'sea'];
const TONES = WATER_TONES;

type LevelFrame = Pick<LocalFrame, 'toGlobal' | 'toLocal'>;

/** Reads a water file, with the checks a loader needs before it is registered. */
export function readSectionWater(data: unknown, routeId: string, routeSha256?: string): SectionWaterFile {
  const file = data as SectionWaterFile;
  if (!file || typeof file !== 'object' || file.schema !== 'tcr-section-water/1') throw new Error('Not a section water file');
  if (file.routeId !== routeId) throw new Error(`Water file is for ${file.routeId}, not ${routeId}`);
  if (routeSha256 !== undefined && file.routeSha256 !== routeSha256) throw new Error(`Water file of ${routeId} was made for another route file`);
  if (!(file.cellM >= 8 && file.cellM <= 400) || !Array.isArray(file.bodies) || !Array.isArray(file.licences)) throw new Error('Section water file is malformed');
  for (const body of file.bodies) {
    const runs = body.runs ?? [];
    if (!TONES.includes(body.tone) || !Array.isArray(body.cells) || body.cells.length % 4 || !Array.isArray(runs) || runs.length % 4) throw new Error('Section water body is malformed');
    for (let n = 0; n < body.cells.length; n += 4) {
      const mask = body.cells[n + 2]!;
      if (![0, 1, 2, 3].every(m => Number.isSafeInteger(body.cells[n + m])) || mask < 1 || mask > 65535 || Math.abs(body.cells[n]!) > 60000 || Math.abs(body.cells[n + 1]!) > 60000 || Math.abs(body.cells[n + 3]!) > 700000) throw new Error('Section water cell is malformed');
    }
    for (let n = 0; n < runs.length; n += 4) {
      const cells = runs[n + 2]!;
      if (![0, 1, 2, 3].every(m => Number.isSafeInteger(runs[n + m])) || cells < 1 || cells > 4000 || Math.abs(runs[n]!) > 60000 || Math.abs(runs[n + 1]!) > 60000 || Math.abs(runs[n + 3]!) > 700000) throw new Error('Section water cell is malformed');
    }
  }
  return file;
}

/** What `at` found: share of the square under water, its level (WGS 84 ellipsoidal) and look. */
export interface WaterAt { share: number; levelM: number; tone: WaterBodyTone }

/** The water of a section, by place in its package's frame. */
export class WaterField {
  readonly cellM: number;
  private readonly slots: Int32Array;
  private readonly mask: Uint16Array;
  private readonly level: Int32Array;
  private readonly tone: Uint8Array;
  private readonly ci: Int32Array;
  private readonly ck: Int32Array;
  readonly count: number;
  constructor(readonly file: SectionWaterFile) {
    this.cellM = file.cellM;
    let count = 0;
    for (const { cells, runs = [] } of file.bodies) { count += cells.length / 4; for (let n = 2; n < runs.length; n += 4) count += runs[n]!; }
    this.count = count;
    let size = 16; while (size < count * 2) size *= 2;
    this.slots = new Int32Array(size).fill(-1); this.mask = new Uint16Array(count); this.level = new Int32Array(count); this.tone = new Uint8Array(count); this.ci = new Int32Array(count); this.ck = new Int32Array(count);
    let at = 0;
    const add = (i: number, k: number, mask: number, level: number, tone: number): void => {
      this.ci[at] = i; this.ck[at] = k; this.mask[at] = mask; this.level[at] = level; this.tone[at] = tone;
      let slot = this.hash(i, k); while (this.slots[slot]! >= 0) slot = slot + 1 & size - 1;
      this.slots[slot] = at++;
    };
    for (const { tone, cells, runs = [] } of file.bodies) {
      const look = TONES.indexOf(tone);
      for (let n = 0; n < cells.length; n += 4) add(cells[n]!, cells[n + 1]!, cells[n + 2]!, cells[n + 3]!, look);
      for (let n = 0; n < runs.length; n += 4) for (let c = 0; c < runs[n + 2]!; c++) add(runs[n]! + c, runs[n + 1]!, 65535, runs[n + 3]!, look);
    }
  }
  private hash(i: number, k: number): number { return (Math.imul(i, 73856093) ^ Math.imul(k, 19349663)) & this.slots.length - 1; }
  private find(i: number, k: number): number {
    for (let slot = this.hash(i, k); ; slot = slot + 1 & this.slots.length - 1) { const at = this.slots[slot]!; if (at < 0 || this.ci[at] === i && this.ck[at] === k) return at; }
  }
  /** Water in the square of `sizeM` around a point; null where there is none. */
  at(x: number, z: number, sizeM: number): WaterAt | null {
    const c = this.cellM, s = c / 4, x0 = x - sizeM / 2, x1 = x + sizeM / 2, z0 = z - sizeM / 2, z1 = z + sizeM / 2;
    let wet = 0, sum = 0, most = 0, tone = 0;
    for (let k = Math.floor(z0 / c); k * c < z1; k++) for (let i = Math.floor(x0 / c); i * c < x1; i++) {
      const at = this.find(i, k); if (at < 0) continue;
      const mask = this.mask[at]!; let here = 0;
      for (let r = 0; r < 4; r++) {
        const bits = mask >> r * 4 & 15; if (!bits) continue;
        const low = k * c + r * s, deep = Math.min(z1, low + s) - Math.max(z0, low); if (deep <= 0) continue;
        for (let b = 0; b < 4; b++) if (bits >> b & 1) { const left = i * c + b * s, wide = Math.min(x1, left + s) - Math.max(x0, left); if (wide > 0) here += wide * deep; }
      }
      wet += here; sum += here * this.level[at]!;
      if (here > most) { most = here; tone = this.tone[at]!; }
    }
    return wet > 0 ? { share: Math.min(1, wet / (sizeM * sizeM)), levelM: sum / wet / 100, tone: TONES[tone]! } : null;
  }
  /** Whether a shore runs through the square around a point (larger squares are judged by whole cells). */
  shoreIn(x: number, z: number, sizeM: number): boolean {
    if (sizeM < this.cellM * 2.5) { const water = this.at(x, z, sizeM); return water !== null && water.share < 1 - 1e-6; }
    const c = this.cellM; let wet = false, dry = false;
    for (let k = Math.floor((z - sizeM / 2) / c); k * c < z + sizeM / 2; k++) for (let i = Math.floor((x - sizeM / 2) / c); i * c < x + sizeM / 2; i++) {
      const at = this.find(i, k), mask = at < 0 ? 0 : this.mask[at]!;
      if (mask) wet = true; if (mask !== 65535) dry = true;
      if (wet && dry) return true;
    }
    return false;
  }
}

const fields = new WeakMap<SectionWaterFile, WaterField>();
/** The water of a section whose file is registered, or null. */
export function waterFieldFor(routeId: string): WaterField | null {
  const file = sectionWater(routeId); if (!file?.bodies.length) return null;
  let field = fields.get(file); if (!field) fields.set(file, field = new WaterField(file));
  return field;
}

/** Height of a level surface at a point of a local frame: it falls away with the Earth. */
export function levelSurfaceY(frame: LevelFrame, x: number, nearY: number, z: number, levelM: number): number {
  const g = frame.toGlobal({ x, y: nearY, z });
  return frame.toLocal({ lat: g.lat, lon: g.lon, height: levelM }).y;
}

/** Largest ground cell (metres) a shore may run through at a distance from the road. */
export const shoreCellM = (roadM: number): number => roadM < 200 ? 8 : roadM < 450 ? 16 : 32;
/** Side of the square whose share of water decides a ground vertex there: two of those cells, without a jump between them. */
export const shoreSquareM = (roadM: number): number => 16 + 16 * Math.min(1, Math.max(0, (roadM - 170) / 60)) + 32 * Math.min(1, Math.max(0, (roadM - 400) / 100));

/** What the water makes of the land at a ground vertex: the land's new height, and the surface there (section frame). */
export interface ShapedLand { land: number; surfaceY: number; wet: boolean; tone: WaterBodyTone }
export function shapeLand(field: WaterField, frame: LevelFrame, x: number, land: number, z: number, roadM: number): ShapedLand | null {
  const water = field.at(x, z, shoreSquareM(roadM)); if (!water) return null;
  const surfaceY = levelSurfaceY(frame, x, land, z, water.levelM), wet = water.share > .5;
  return { surfaceY, wet, tone: water.tone, land: wet ? Math.min(land, surfaceY - WATER_BED_M * (water.share - .5) * 2) : Math.max(land, surfaceY + SHORE_RISE_M * (.5 - water.share) * 2) };
}

/** Whether a tree or a house at this ground height would stand in the water. */
export function inSectionWater(field: WaterField, frame: LevelFrame, x: number, groundY: number, z: number): boolean {
  const water = field.at(x, z, 14);
  return water !== null && water.share > .15 && groundY < levelSurfaceY(frame, x, groundY, z, water.levelM) + .6;
}

export interface WaterMesh { tone: WaterBodyTone; positions: Float32Array; indices: Uint32Array; uvs: number[] }
/**
 * Water surfaces over the ground cells with a vertex under water, one mesh per look. `triangles`
 * are the ground's own vertex numbers, three to a triangle; `surfaceY` holds the water's height at each vertex (NaN where unknown) and
 * `tone` the look (0 where the vertex is not under water, else 1 + its place in the list of tones).
 */
export function waterOverGround(positions: ArrayLike<number>, triangles: ArrayLike<number>, surfaceY: Float64Array, tone: Uint8Array, anchor: Readonly<Vec3>): WaterMesh[] {
  const meshes = TONES.map(() => ({ positions: [] as number[], indices: [] as number[], uvs: [] as number[], ids: new Map<number, number>() }));
  const cell = [0, 0, 0];
  for (let t = 0; t < triangles.length; t += 3) {
    cell[0] = triangles[t]!; cell[1] = triangles[t + 1]!; cell[2] = triangles[t + 2]!;
    // The most common look of its vertices under water; none, no surface.
    const seen = [0, 0, 0]; let any = false, sum = 0, known = 0;
    for (const v of cell) { const t = tone[v]!; if (t) { seen[t - 1]!++; any = true; } }
    if (!any) continue;
    for (const v of cell) if (!Number.isNaN(surfaceY[v]!)) { sum += surfaceY[v]!; known++; }
    const mesh = meshes[seen.indexOf(Math.max(...seen))]!;
    for (const v of cell) {
      let id = mesh.ids.get(v);
      if (id === undefined) {
        id = mesh.positions.length / 3; mesh.ids.set(v, id);
        const x = positions[v * 3]!, z = positions[v * 3 + 2]!;
        mesh.positions.push(x, Number.isNaN(surfaceY[v]!) ? sum / known : surfaceY[v]!, z); mesh.uvs.push((x + anchor.x) / 8, (z + anchor.z) / 8);
      }
      mesh.indices.push(id);
    }
  }
  return meshes.flatMap((mesh, n) => mesh.indices.length ? [{ tone: TONES[n]!, positions: Float32Array.from(mesh.positions), indices: Uint32Array.from(mesh.indices), uvs: mesh.uvs }] : []);
}
