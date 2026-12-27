/**
 * What the roads ask of the ground around them. Every stretch of pavement (highway, ramp,
 * crossroad, overpass approach), bridge deck, tunnel roof and tunnel portal near a tile is a chain
 * of short segments with a width and a height at each edge. At any point they give the highest the
 * ground may stand (`cap`: below pavement and decks, rising at a cut slope beside a road), the
 * lowest it may fall (`support`: the embankment under a road and its fill slope) and, under
 * pavement, the exact height of the formation (`foot`). corridor-ground.ts builds the ground from
 * these and the natural land, so fills, cuts, abutments and ramps all belong to one surface.
 */
export interface EdgePair { lx: number; ly: number; lz: number; rx: number; ry: number; rz: number }

/** The road rests on the ground here. */
export const SUPPORT = 1;
/** The ground stays under it. */
export const CAP = 2;
/** Open air below: a deck, held clear of the ground but not carried by it. */
export const DECK = 4;
/** Earth cover over a tunnel: the ground is at least this high, and there is no road on it. */
export const COVER = 8;
/** Nothing beyond the first / last cross-section: a road that goes into a tunnel. */
export const FLAT_START = 16;
export const FLAT_END = 32;
/** A tunnel portal's box: the hillside meets it at the top of its walls. */
export const BOX = 64;
/** One of two directions at different levels: no cell under its pavement reaches up to the other one's ground (the median between is a surface of its own). */
export const LEVEL = 128;

/** Depth of the formation below the pavement. */
export const FORMATION_M = .35;
/** Level strip beside the pavement edge (ditch or berm): no cell of the ground grid that touches the pavement reaches past it. */
export const BENCH_M = 6.5;
/** Farthest a road shapes the ground beside it. */
export const GRADING_REACH_M = 72;
const HASH_M = 32;

/** Rise of the highest allowed ground beyond the pavement edge: ditch, 1:2 cut, then steeper. */
export function cutRise(d: number): number {
  if (d <= BENCH_M) return 0;
  return d < 22 ? (d - BENCH_M) / 2 : (22 - BENCH_M) / 2 + (d - 22) / 1.2;
}
/** Fall of an embankment beyond the pavement edge: 1:3 beside the road, 1:2, then 1:1.5. */
export function fillFall(d: number): number {
  if (d <= 1) return 0;
  if (d < 7) return (d - 1) / 3;
  return d < 25 ? 2 + (d - 7) / 2 : 11 + (d - 25) / 1.5;
}

/** Beside a lower road the ground stays down even under a higher road next to it, whose edge a wall holds. */
const wallRise = (d: number) => .3 + Math.max(0, d - 3) * 1.2;

export interface GroundRule {
  cap: number; support: number; foot: number;
  /** Cap under pavement from every other road that lies lower beside it. */
  low: number;
  /** Cap from decks and portal boxes, which holds under pavement too. */
  hardCap: number;
  /** Top of the earth right over a tunnel: no cut beside it reaches in there. */
  cover: number;
  /** Distance to the nearest edge of a road that rests on the ground (Infinity beyond GRADING_REACH_M). */
  edge: number;
  /** Distance to the nearest portal box. */
  box: number;
}

export class GroundBodies {
  private readonly v: number[] = [];
  private readonly planes: number[] = [];
  private readonly hash = new Map<number, number[]>();
  private readonly rule: GroundRule = { cap: Infinity, support: -Infinity, foot: Infinity, low: Infinity, cover: -Infinity, hardCap: Infinity, edge: Infinity, box: Infinity };
  /** One chain of cross-sections. `drop` is extra depth below the surface (swale, deck depth). */
  chain(rows: readonly EdgePair[], flags: number, drop = 0): void {
    if (rows.length < 2) return;
    // Beyond a flat end nothing of the chain counts, its earlier segments included.
    const plane = (at: EdgePair, inner: EdgePair): number => {
      const x = (at.lx + at.rx) / 2, z = (at.lz + at.rz) / 2, ax = at.rx - at.lx, az = at.rz - at.lz;
      // Square to the cross-section itself.
      const out = (x - (inner.lx + inner.rx) / 2) * az - (z - (inner.lz + inner.rz) / 2) * ax < 0 ? -1 : 1, dx = az * out, dz = -ax * out, l = Math.hypot(dx, dz) || 1;
      return this.planes.push(x, z, dx / l, dz / l) - 4;
    };
    const first = rows[0]!, last = rows[rows.length - 1]!;
    const from = flags & FLAT_START ? plane(first, rows[1]!) : -1, to = flags & FLAT_END ? plane(last, rows[rows.length - 2]!) : -1;
    const near = (a: EdgePair, b: EdgePair) => Math.hypot(a.lx - b.lx, a.lz - b.lz) < GRADING_REACH_M * 1.5;
    for (let i = 1; i < rows.length; i++) this.segment(rows[i - 1]!, rows[i]!, flags, drop, from >= 0 && near(rows[i]!, first) ? from : -1, to >= 0 && near(rows[i - 1]!, last) ? to : -1);
  }
  private beyond(plane: number, x: number, z: number): boolean {
    const p = this.planes; return plane >= 0 && (x - p[plane]!) * p[plane + 2]! + (z - p[plane + 1]!) * p[plane + 3]! > 0;
  }
  private segment(a: EdgePair, b: EdgePair, flags: number, drop: number, from: number, to: number): void {
    const ax = (a.lx + a.rx) / 2, az = (a.lz + a.rz) / 2, bx = (b.lx + b.rx) / 2, bz = (b.lz + b.rz) / 2;
    let dx = bx - ax, dz = bz - az; const length = Math.hypot(dx, dz);
    if (length < .05) return;
    dx /= length; dz /= length;
    // Across: positive toward the right edge.
    let nx = dz, nz = -dx;
    if ((a.rx - a.lx) * nx + (a.rz - a.lz) * nz < 0) { nx = -nx; nz = -nz; }
    const at = this.v.length;
    this.v.push(ax, az, dx, dz, nx, nz, length, Math.hypot(a.rx - a.lx, a.rz - a.lz) / 2, Math.hypot(b.rx - b.lx, b.rz - b.lz) / 2, a.ly, a.ry, b.ly, b.ry, flags, drop, from, to);
    const reach = GRADING_REACH_M, i0 = Math.floor((Math.min(a.lx, a.rx, b.lx, b.rx) - reach) / HASH_M), i1 = Math.floor((Math.max(a.lx, a.rx, b.lx, b.rx) + reach) / HASH_M);
    const j0 = Math.floor((Math.min(a.lz, a.rz, b.lz, b.rz) - reach) / HASH_M), j1 = Math.floor((Math.max(a.lz, a.rz, b.lz, b.rz) + reach) / HASH_M);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const key = (i + 65536) * 131072 + j + 65536, list = this.hash.get(key);
      if (list) list.push(at); else this.hash.set(key, [at]);
    }
  }
  /** The rule at a point; the returned object is reused by the next call. */
  at(x: number, z: number): GroundRule {
    const r = this.rule, v = this.v;
    r.cap = r.foot = r.low = r.hardCap = r.edge = r.box = Infinity; r.support = r.cover = -Infinity;
    const list = this.hash.get((Math.floor(x / HASH_M) + 65536) * 131072 + Math.floor(z / HASH_M) + 65536);
    if (!list) return r;
    for (const s of list) {
      const px = x - v[s]!, pz = z - v[s + 1]!, along = px * v[s + 2]! + pz * v[s + 3]!, length = v[s + 6]!, flags = v[s + 13]!;
      if (this.beyond(v[s + 15]!, x, z) || this.beyond(v[s + 16]!, x, z)) continue;
      const t = along <= 0 ? 0 : along >= length ? 1 : along / length, over = along < 0 ? -along : along > length ? along - length : 0;
      const lateral = px * v[s + 4]! + pz * v[s + 5]!, half = v[s + 7]! + (v[s + 8]! - v[s + 7]!) * t, beside = Math.abs(lateral) - half;
      if (over > GRADING_REACH_M || beside > GRADING_REACH_M) continue;
      const d = over > 0 ? beside > 0 ? Math.sqrt(over * over + beside * beside) : over : beside;
      if (d > GRADING_REACH_M) continue;
      const u = half > 0 ? Math.max(0, Math.min(1, (lateral / half + 1) / 2)) : .5;
      const left = v[s + 9]! + (v[s + 11]! - v[s + 9]!) * t, right = v[s + 10]! + (v[s + 12]! - v[s + 10]!) * t;
      const y = left + (right - left) * u - v[s + 14]!;
      if (flags & BOX) { r.box = Math.min(r.box, Math.max(0, d)); const c = y + Math.max(0, d - 2.5); r.hardCap = Math.min(r.hardCap, c); r.cap = Math.min(r.cap, c); continue; }
      if (flags & DECK) { const c = y + Math.max(0, d - 2); r.cap = Math.min(r.cap, c); if (d <= 1) r.hardCap = Math.min(r.hardCap, c); continue; }
      if (flags & COVER) { if (over <= 0 && d <= 3) r.cover = Math.max(r.cover, y); r.support = Math.max(r.support, y - Math.max(0, d - .5) / 1.5); continue; }
      const formation = y - FORMATION_M;
      if (flags & CAP) { r.cap = Math.min(r.cap, formation + cutRise(d)); r.low = Math.min(r.low, formation + (flags & LEVEL ? Math.max(0, d - BENCH_M) * 1.2 : wallRise(d))); }
      if (flags & SUPPORT) {
        // The end of an embankment (at a bridge) falls at 1:1.5 toward the span, and round its corners in a cone from the one slope to the other.
        const side = fillFall(d), front = over > 0 ? over / (over + Math.max(0, beside)) : 0;
        r.support = Math.max(r.support, formation - (front ? side + (Math.max(0, d - .5) / 1.5 - side) * front : side));
        if (d <= 1) r.foot = Math.min(r.foot, formation);
        r.edge = Math.min(r.edge, over > 0 ? d : Math.abs(d));
      }
    }
    return r;
  }
}
