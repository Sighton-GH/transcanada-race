/**
 * The mapped land on the Minimum level's ground (D37, G29). For the weakest graphics cards the land is worked out once for
 * every corner of the ground, here on the page and a few at a time, and stored in the mesh: a pixel then costs what it did
 * without the land. Colours run softly from corner to corner; the shore is carried as a distance to it, so it stays a
 * clean line. The other levels read the ground map itself (land-ground.ts).
 */
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { EDGE_RANGE_M } from '../world/land-map';
import type { PaintedSquare } from '../world/land-painting';

export const CORNER_ATTRIBUTE = 'landTint';
/** Tints are stored as bytes, 1 being this many times the picture's own colour. */
export const TINT_RANGE = 2.8;
/** Mean display colour of the two scanned ground pictures: what they are divided by, so that the land's own colour comes out. */
export const PICTURE = { forest: [.568, .529, .366], gravel: [.573, .513, .408] } as const;
/** Texels across the colours kept for a square: 16 m each near the car. */
const KEPT_PX = 64;
/** Corners looked at before the clock is, and the time they may take in a frame: more while a new stretch is waiting. */
const STEP = 512, BUDGET_MS = .7, BUSY_MS = 2.5, BUSY = 30_000;

/** What is kept of one painted square. */
interface Kept { /** Red, green, blue (not multiplied by the cover) and the cover. */ readonly tint: Uint8Array; /** The distance to the nearest shore, as in the detail layer. */ readonly shore: Uint8Array; readonly shorePx: number; readonly size: number }
interface Ground { readonly mesh: Mesh; readonly coords: Float32Array; /** Colour the plain ground is drawn with, and whether it is rock. */ readonly own: readonly [number, number, number]; readonly rock: boolean; readonly gravel: boolean; readonly box: readonly [number, number, number, number]; tint: Uint8Array | null; buffer: VertexBuffer | null; next: number }
export interface LandLookup { /** Layer number and one, of the fine or the coarse square over a place, or 0. */ readonly at: (section: number, i: number, j: number, coarse: boolean) => number; readonly coarse: number }

/** Keeps of a square what the corners need. `light` lifts the painted colour as the shader of the other levels does. */
export function keepSquare(levels: NonNullable<PaintedSquare['levels']>, size: number, baked: boolean, light: number): Kept {
  const from = levels.colour.find(level => level.length === KEPT_PX * KEPT_PX * 4)!, detail = levels.detail[0]!, px = Math.round(Math.sqrt(detail.length / 4)), tint = new Uint8Array(from.length), shore = new Uint8Array(px * px);
  for (let k = 0; k < shore.length; k++) shore[k] = detail[k * 4 + 1]!;
  const small = levels.detail[1]!, across = Math.round(Math.sqrt(small.length / 4));
  for (let k = 0; k < KEPT_PX * KEPT_PX; k++) {
    const o = k * 4, a = from[o + 3]!, up = a ? 1 / a : 0, r = from[o]! * up, g = from[o + 1]! * up, b = from[o + 2]! * up, grey = r * .3 + g * .59 + b * .11;
    // Streets and lots are in the detail layer, unless the picture has them painted in.
    const d = (Math.floor((Math.floor(k / KEPT_PX) + .5) * across / KEPT_PX) * across + Math.floor((k % KEPT_PX + .5) * across / KEPT_PX)) * 4, paved = baked ? 0 : Math.min(1, Math.max(0, (small[d]! / 127.5 - 1) * EDGE_RANGE_M * size / 16 + .5)), tone = small[d + 2]! / 255;
    [r, g, b].forEach((c, n) => { const land = (grey + (c - grey) * .86) * light, street = [.285, .285, .29][n]! + ([.56, .52, .46][n]! - [.285, .285, .29][n]!) * tone; tint[o + n] = Math.min(255, Math.round((land + (street - land) * paved) * 255)); });
    tint[o + 3] = Math.max(a, Math.round(paved * 255));
  }
  return { tint, shore, shorePx: px, size };
}

export class LandCorners {
  private readonly kept: (Kept | null)[] = [];
  private readonly grounds = new Set<Ground>();
  private readonly waiting = new Set<Ground>();
  private left = 0;
  private on = false;
  constructor(private readonly lookup: LandLookup) {}
  get pending(): number { return this.waiting.size; }
  /** A piece of ground that carries land coordinates (three numbers a corner). */
  add(mesh: Mesh, coords: Float32Array, own: readonly [number, number, number], rock: boolean, gravel = false): void {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < coords.length; k += 3) { x0 = Math.min(x0, coords[k]!); x1 = Math.max(x1, coords[k]!); z0 = Math.min(z0, coords[k + 1]!); z1 = Math.max(z1, coords[k + 1]!); }
    const ground: Ground = { mesh, coords, own, rock, gravel, box: [x0, x1, z0, z1], tint: null, buffer: null, next: 0 };
    this.grounds.add(ground); mesh.onDisposeObservable.addOnce(() => { this.grounds.delete(ground); this.waiting.delete(ground); });
    if (this.on) this.again(ground);
  }
  /** Changes with every square that was painted or given up. */
  revision = 0;
  /** Metres to the nearest shore at a place on the map, positive in the water, as far as the map tells them apart; null where nothing is painted yet. */
  shoreAt(x: number, z: number, section: number): number | null {
    if (!section) return null;
    const { coarse } = this.lookup, i = Math.floor(x), j = Math.floor(z), fine = this.lookup.at(section, i, j, false), layer = fine || this.lookup.at(section, i, j, true), kept = layer ? this.kept[layer - 1] : null; if (!kept) return null;
    const px = kept.shorePx, u = fine ? x - i : x / coarse - Math.floor(x / coarse), v = fine ? z - j : z / coarse - Math.floor(z / coarse);
    return (kept.shore[Math.min(px - 1, Math.floor(v * px)) * px + Math.min(px - 1, Math.floor(u * px))]! / 127.5 - 1) * EDGE_RANGE_M * kept.size;
  }
  /** Only the Minimum level needs the corners coloured. */
  use(on: boolean): void { if (on === this.on) return; this.on = on; this.waiting.clear(); this.left = 0; if (on) for (const ground of this.grounds) this.again(ground); }
  /** A square was painted, or given up (null). */
  square(layer: number, section: number, i: number, j: number, size: number, kept: Kept | null): void {
    this.kept[layer] = kept; this.revision++; if (!this.on) return;
    for (const ground of this.grounds) { const [x0, x1, z0, z1] = ground.box; if (ground.coords[2] === section && x1 >= i * size && x0 <= (i + 1) * size && z1 >= j * size && z0 <= (j + 1) * size) this.again(ground); }
  }
  private again(ground: Ground): void { if (!this.waiting.has(ground)) this.left += ground.coords.length / 3; ground.next = 0; this.waiting.add(ground); }
  /** Colours some of the corners that wait. */
  step(clock: () => number = () => performance.now()): void {
    if (!this.on || !this.waiting.size) return;
    const until = clock() + (this.left > BUSY ? BUSY_MS : BUDGET_MS);
    for (const ground of this.waiting) {
      const corners = ground.coords.length / 3; ground.tint ??= new Uint8Array(corners * 4); const normals = ground.rock ? ground.mesh.getVerticesData(VertexBuffer.NormalKind) : null;
      while (ground.next < corners) { const to = Math.min(corners, ground.next + STEP); this.colour(ground, ground.next, to, normals); this.left -= to - ground.next; ground.next = to; if (clock() >= until) break; }
      if (ground.next < corners) return;
      this.waiting.delete(ground); this.store(ground);
      if (clock() >= until) break;
    }
    if (!this.waiting.size) this.left = 0;
  }
  private store(ground: Ground): void {
    if (ground.buffer) { ground.buffer.update(ground.tint!); return; }
    ground.buffer = new VertexBuffer(ground.mesh.getEngine(), ground.tint!, CORNER_ATTRIBUTE, true, false, 4, false, 0, 4, Constants.UNSIGNED_BYTE, true, true);
    ground.mesh.setVerticesBuffer(ground.buffer);
  }
  private colour({ coords, own, tint, gravel }: Ground, from: number, to: number, normals: ArrayLike<number> | null): void {
    const { coarse } = this.lookup, mean = gravel ? PICTURE.gravel : PICTURE.forest;
    for (let k = from; k < to; k++) {
      const x = coords[k * 3]!, z = coords[k * 3 + 1]!, section = coords[k * 3 + 2]!, i = Math.floor(x), j = Math.floor(z);
      let r = own[0], g = own[1], b = own[2], shore = 0;
      if (section) {
        const fine = this.lookup.at(section, i, j, false), layer = fine || this.lookup.at(section, i, j, true), kept = layer ? this.kept[layer - 1] : null;
        if (kept) {
          const u = fine ? x - i : x / coarse - Math.floor(x / coarse), v = fine ? z - j : z / coarse - Math.floor(z / coarse), o = (Math.min(KEPT_PX - 1, Math.floor(v * KEPT_PX)) * KEPT_PX + Math.min(KEPT_PX - 1, Math.floor(u * KEPT_PX))) * 4;
          let cover = kept.tint[o + 3]! / 255;
          if (normals) { const steep = Math.min(1, Math.max(0, (normals[k * 3 + 1]! - .66) / .16)); cover *= 1 - .88 * (1 - steep * steep * (3 - 2 * steep)); }
          const share = cover / 255; r += kept.tint[o]! * share / mean[0] - r * cover; g += kept.tint[o + 1]! * share / mean[1] - g * cover; b += kept.tint[o + 2]! * share / mean[2] - b * cover;
          const px = kept.shorePx, a = Math.min(px - 1.001, Math.max(0, u * px - .5)), c = Math.min(px - 1.001, Math.max(0, v * px - .5)), a0 = Math.floor(a), c0 = Math.floor(c), s = (q: number, w: number) => kept.shore[w * px + q]!;
          const near = s(a0, c0) + (s(a0 + 1, c0) - s(a0, c0)) * (a - a0), next = s(a0, c0 + 1) + (s(a0 + 1, c0 + 1) - s(a0, c0 + 1)) * (a - a0);
          shore = Math.min(255, Math.max(0, 127.5 + (near + (next - near) * (c - c0) - 127.5) * kept.size));
        }
      }
      const at = k * 4; tint![at] = Math.max(1, Math.min(255, r * 255 / TINT_RANGE)); tint![at + 1] = Math.min(255, g * 255 / TINT_RANGE); tint![at + 2] = Math.min(255, b * 255 / TINT_RANGE); tint![at + 3] = shore;
    }
  }
}
