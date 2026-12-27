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
import { holdsWater } from './look/water';

export const CORNER_ATTRIBUTE = 'landTint';
/**
 * The fourth byte of a corner says two things: up to this share of its range how much of the ground's own look the painted colour
 * covers, and from there up how near the shore is. Water lies on painted land only, so the two never need the byte at one time.
 */
export const COVER_SHARE = .3;
/** Under a corner that carries no paint: near enough to all the land's colours not to show between it and the next. */
const PLAIN = [.42, .42, .27] as const;
/** Texels across the colours kept for a square: 16 m each near the car. */
const KEPT_PX = 64;
/** Corners looked at before the clock is, and the time they may take in a frame: more while a new stretch is waiting. */
const STEP = 512, BUDGET_MS = .7, BUSY_MS = 2.5, BUSY = 30_000;

/** What is kept of one painted square. */
interface Kept { /** Red, green, blue (not multiplied by the cover) and the cover. */ readonly tint: Uint8Array; /** The distance to the nearest shore, as in the detail layer. */ readonly shore: Uint8Array; readonly shorePx: number; readonly size: number }
interface Ground { readonly mesh: Mesh; readonly coords: Float32Array; readonly box: readonly [number, number, number, number]; tint: Uint8Array | null; buffer: VertexBuffer | null; next: number }
export interface LandLookup { /** Layer number and one, of the fine or the coarse square over a place, or 0. */ readonly at: (section: number, i: number, j: number, coarse: boolean) => number; readonly coarse: number }

/** From this fourth byte on a corner has water: half a metre short of the shore, where the shader (land-ground.ts) begins to draw it. */
const WET_FROM = Math.floor(255 * (COVER_SHARE + (1 - COVER_SHARE) * (.5 - .5 / .875 / (2 * EDGE_RANGE_M)))) - 1;
function hasWater(tint: Uint8Array): boolean { for (let k = 3; k < tint.length; k += 4) if (tint[k]! >= WET_FROM) return true; return false; }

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
  private readonly beds = new WeakSet<Mesh>();
  add(mesh: Mesh, coords: Float32Array, bed = false): void {
    if (bed) this.beds.add(mesh);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < coords.length; k += 3) { x0 = Math.min(x0, coords[k]!); x1 = Math.max(x1, coords[k]!); z0 = Math.min(z0, coords[k + 1]!); z1 = Math.max(z1, coords[k + 1]!); }
    const ground: Ground = { mesh, coords, box: [x0, x1, z0, z1], tint: null, buffer: null, next: 0 };
    this.grounds.add(ground); mesh.onDisposeObservable.addOnce(() => { this.grounds.delete(ground); if (this.waiting.delete(ground)) this.left -= ground.coords.length / 3 - ground.next; });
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
  /** The painted colour (display values, 0..1) at a place of the ground map in fine squares, softly between the points kept; null where nothing covers it. The grass by the road takes it (look/verge.ts). */
  tintAt(section: number, x: number, z: number): [number, number, number] | null {
    const { coarse } = this.lookup, fine = this.lookup.at(section, Math.floor(x), Math.floor(z), false), layer = fine || this.lookup.at(section, Math.floor(x), Math.floor(z), true), kept = layer ? this.kept[layer - 1] : null; if (!kept) return null;
    const u = (fine ? x - Math.floor(x) : x / coarse - Math.floor(x / coarse)) * KEPT_PX - .5, v = (fine ? z - Math.floor(z) : z / coarse - Math.floor(z / coarse)) * KEPT_PX - .5, i = Math.floor(u), j = Math.floor(v), out: [number, number, number] = [0, 0, 0]; let cover = 0;
    for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
      const o = (Math.min(KEPT_PX - 1, Math.max(0, j + b)) * KEPT_PX + Math.min(KEPT_PX - 1, Math.max(0, i + a))) * 4, w = Math.abs(1 - a - (u - i)) * Math.abs(1 - b - (v - j)) * kept.tint[o + 3]! / 255;
      cover += w; for (let k = 0; k < 3; k++) out[k]! += w * kept.tint[o + k]! / 255;
    }
    if (cover < .4) return null; return [out[0] / cover, out[1] / cover, out[2] / cover];
  }
  private again(ground: Ground): void {
    // Repainting invalidates the completed prefix too. Count it again and
    // put the restarted mesh behind tiles still waiting for their first pass.
    this.left += this.waiting.delete(ground) ? ground.next : ground.coords.length / 3;
    ground.next = 0;
    this.waiting.add(ground);
  }
  /** Colours some of the corners that wait. */
  step(clock: () => number = () => performance.now()): void {
    if (!this.on || !this.waiting.size) return;
    const until = clock() + (this.left > BUSY ? BUSY_MS : BUDGET_MS);
    for (const ground of this.waiting) {
      const corners = ground.coords.length / 3; ground.tint ??= new Uint8Array(corners * 4);
      while (ground.next < corners) { const to = Math.min(corners, ground.next + STEP); this.colour(ground, ground.next, to); this.left -= to - ground.next; ground.next = to; if (clock() >= until) break; }
      if (ground.next < corners) return;
      this.waiting.delete(ground); this.store(ground);
      if (clock() >= until) break;
    }
    if (!this.waiting.size) this.left = 0;
  }
  private store(ground: Ground): void {
    if (this.beds.has(ground.mesh)) {
      const tint = ground.tint!;
      for (let i = 3; i < tint.length; i += 4) if (tint[i]! >= WET_FROM) {
        tint[i-3] = 91; tint[i-2] = 84; tint[i-1] = 70; tint[i] = Math.floor(COVER_SHARE*255);
      }
    }
    holdsWater(ground.mesh, hasWater(ground.tint!));
    if (ground.buffer) { ground.buffer.update(ground.tint!); return; }
    ground.buffer = new VertexBuffer(ground.mesh.getEngine(), ground.tint!, CORNER_ATTRIBUTE, true, false, 4, false, 0, 4, Constants.UNSIGNED_BYTE, true, true);
    ground.mesh.setVerticesBuffer(ground.buffer);
  }
  /** Rock and bare soil on steep ground are drawn by the pixel (look/surface-look.ts), whatever covers the corner. */
  private colour({ coords, tint }: Ground, from: number, to: number): void {
    const { coarse } = this.lookup;
    for (let k = from; k < to; k++) {
      const x = coords[k * 3]!, z = coords[k * 3 + 1]!, section = coords[k * 3 + 2]!, i = Math.floor(x), j = Math.floor(z);
      let r = 0, g = 0, b = 0, cover = 0, shore = 0;
      if (section) {
        const fine = this.lookup.at(section, i, j, false), layer = fine || this.lookup.at(section, i, j, true), kept = layer ? this.kept[layer - 1] : null;
        if (kept) {
          const u = fine ? x - i : x / coarse - Math.floor(x / coarse), v = fine ? z - j : z / coarse - Math.floor(z / coarse);
          // Softly between the points kept: the nearest alone drew them as squares of 16 m.
          { const a = Math.min(KEPT_PX - 1.001, Math.max(0, u * KEPT_PX - .5)), c = Math.min(KEPT_PX - 1.001, Math.max(0, v * KEPT_PX - .5)), a0 = Math.floor(a), c0 = Math.floor(c), fa = a - a0, fc = c - c0;
            for (let n = 0; n < 4; n++) { const o = ((c0 + (n >> 1)) * KEPT_PX + a0 + (n & 1)) * 4, w = (n & 1 ? fa : 1 - fa) * (n >> 1 ? fc : 1 - fc) * kept.tint[o + 3]!; cover += w; r += w * kept.tint[o]!; g += w * kept.tint[o + 1]!; b += w * kept.tint[o + 2]!; } }
          const px = kept.shorePx, a = Math.min(px - 1.001, Math.max(0, u * px - .5)), c = Math.min(px - 1.001, Math.max(0, v * px - .5)), a0 = Math.floor(a), c0 = Math.floor(c), s = (q: number, w: number) => kept.shore[w * px + q]!;
          const near = s(a0, c0) + (s(a0 + 1, c0) - s(a0, c0)) * (a - a0), next = s(a0, c0 + 1) + (s(a0 + 1, c0 + 1) - s(a0, c0 + 1)) * (a - a0);
          shore = Math.min(255, Math.max(0, 127.5 + (near + (next - near) * (c - c0) - 127.5) * kept.size));
        }
      }
      // Of a faint paint only a few steps of each colour are kept, and divided by its cover they turn into any colour at all: turquoise
      // banks. And near a shore the fourth byte tells the distance, so the colour is laid on whole. It has to be right by itself there.
      const at = k * 4, own = cover > 2 ? Math.min(1, cover / (shore > 0 ? 255 : 48)) : 0, up = own ? own / cover : 0;
      r = r * up + PLAIN[0] * 255 * (1 - own); g = g * up + PLAIN[1] * 255 * (1 - own); b = b * up + PLAIN[2] * 255 * (1 - own);
      tint![at] = Math.max(1, r); tint![at + 1] = g; tint![at + 2] = b; tint![at + 3] = shore > 0 ? 255 * COVER_SHARE + shore * (1 - COVER_SHARE) : cover * COVER_SHARE;
    }
  }
}
