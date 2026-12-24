/**
 * Small modelling kit for the roadworks and crash scenes: shapes are appended to plain arrays, with no Babylon objects, so
 * a scene can be built a piece at a time while the game runs (and in tests). Local axes: x right, y up, z forward, metres.
 *
 * Every surface takes its colour, roughness and metalness from one swatch of a shared palette (SWATCHES, two small
 * textures), so all of a scene's machines, barriers and wrecks draw as one mesh with one material. Vertex colours darken a
 * swatch with grime and with the shade of the ground.
 */
import { PLAIN_UV } from './scene-wear';

export interface Swatch { albedo: string; roughness: number; metal?: number; glow?: number; /** Metres of surface one tile of wear covers (src/render/scene-wear.ts); none on glass and lamps. */ wear?: number; /** Coarse: concrete, soil, timber. Drawn with stronger wear. */ coarse?: true }
/** Colours are of ordinary equipment, not of any company. */
export const SWATCHES = {
  machineYellow: { albedo: '#d9a316', roughness: .42, wear: 2.6 }, machineWhite: { albedo: '#d9dad6', roughness: .4, wear: 2.6 }, machineDark: { albedo: '#26282a', roughness: .62, wear: 2.6 },
  orange: { albedo: '#e8590c', roughness: .55, wear: 2.6 }, coneOrange: { albedo: '#f0560d', roughness: .6, wear: 2.6 }, sheetingWhite: { albedo: '#eef0ee', roughness: .35, glow: .1, wear: 2.6 }, sheetingOrange: { albedo: '#f4680f', roughness: .4, glow: .1, wear: 2.6 }, sheetingRed: { albedo: '#c4161c', roughness: .4, glow: .08, wear: 2.6 },
  steel: { albedo: '#8f9496', roughness: .34, metal: .9, wear: 1.4 }, wornSteel: { albedo: '#6f6a63', roughness: .5, metal: .75, wear: 1.4 }, rust: { albedo: '#6d4630', roughness: .85, metal: .2, wear: 1.4 }, chrome: { albedo: '#c9cdd0', roughness: .16, metal: 1 },
  rubber: { albedo: '#1b1c1d', roughness: .92, wear: 1.4 }, blackPlastic: { albedo: '#17191a', roughness: .66, wear: 1.4 }, underbody: { albedo: '#101112', roughness: .95, wear: 1.4 }, seat: { albedo: '#2c2e31', roughness: .9 },
  glass: { albedo: '#10181c', roughness: .06, metal: .35 }, crazedGlass: { albedo: '#66727a', roughness: .42, metal: .1 }, wet: { albedo: '#0c0d0e', roughness: .36 }, crackedLine: { albedo: '#a4b0b4', roughness: .5, glow: .04 }, lampClear: { albedo: '#dfe5e6', roughness: .1, metal: .4 }, lampRed: { albedo: '#8f0f12', roughness: .16, glow: .05 }, lampAmber: { albedo: '#c86a08', roughness: .18, glow: .05 }, lampBlue: { albedo: '#173f93', roughness: .16 },
  concrete: { albedo: '#a9a69e', roughness: .93, wear: 1.3, coarse: true }, concreteDark: { albedo: '#7f7c75', roughness: .95, wear: 1.3, coarse: true }, earth: { albedo: '#6b5138', roughness: 1, wear: .9, coarse: true }, earthDark: { albedo: '#4d3a29', roughness: 1, wear: .9, coarse: true }, gravel: { albedo: '#8a857b', roughness: 1, wear: .5, coarse: true }, asphaltHot: { albedo: '#141415', roughness: .72, wear: .8 }, asphaltMilled: { albedo: '#3a3937', roughness: 1, wear: .7 }, culvert: { albedo: '#23262a', roughness: .7, wear: 1.4 }, pipeSteel: { albedo: '#9a9d9e', roughness: .4, metal: .8, wear: 1.4 }, timber: { albedo: '#96744c', roughness: .85, wear: .6, coarse: true },
  soot: { albedo: '#0a0a0a', roughness: 1 }, silver: { albedo: '#aeb3b6', roughness: .3, metal: .6, wear: 1.4 },
  policeBlue: { albedo: '#1b3b7a', roughness: .28, wear: 4 }, ambulanceWhite: { albedo: '#f1f2ef', roughness: .32, wear: 2.6 }, ambulanceStripe: { albedo: '#e0701a', roughness: .35, glow: .05 }, fireRed: { albedo: '#a80f12', roughness: .22, wear: 2.6 }, fireYellow: { albedo: '#d9d325', roughness: .35, glow: .07 }, towBlue: { albedo: '#22509b', roughness: .3, wear: 2.6 },
  paint0: { albedo: '#b9bdc0', roughness: .27, metal: .55, wear: 4 }, paint1: { albedo: '#1d2023', roughness: .22, metal: .3, wear: 4 }, paint2: { albedo: '#7c1417', roughness: .24, metal: .3, wear: 4 }, paint3: { albedo: '#23405f', roughness: .25, metal: .45, wear: 4 }, paint4: { albedo: '#e4e6e4', roughness: .25, wear: 4 }, paint5: { albedo: '#4c5558', roughness: .26, metal: .5, wear: 4 }, paint6: { albedo: '#5d6a55', roughness: .3, metal: .3, wear: 4 }, paint7: { albedo: '#8c6b43', roughness: .28, metal: .45, wear: 4 },
  bareMetal: { albedo: '#8a8f92', roughness: .38, metal: .85, wear: 1.4 },
} as const satisfies Record<string, Swatch>;
export type SwatchName = keyof typeof SWATCHES;
export const SWATCH_NAMES = Object.keys(SWATCHES) as SwatchName[];
export const PALETTE_COLUMNS = 8, PALETTE_ROWS = 8;
/** Texture coordinates of the middle of a swatch. */
export function swatchUv(name: SwatchName): readonly [number, number] { const i = SWATCH_NAMES.indexOf(name); return [(i % PALETTE_COLUMNS + .5) / PALETTE_COLUMNS, (Math.floor(i / PALETTE_COLUMNS) + .5) / PALETTE_ROWS]; }

export type Vec = readonly [number, number, number];
/** Affine transform: columns x, y, z axes and the origin. */
export type Frame = { x: Vec; y: Vec; z: Vec; o: Vec };
export const IDENTITY: Frame = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], o: [0, 0, 0] };
const apply = (f: Frame, p: Vec): Vec => [f.x[0] * p[0] + f.y[0] * p[1] + f.z[0] * p[2] + f.o[0], f.x[1] * p[0] + f.y[1] * p[1] + f.z[1] * p[2] + f.o[1], f.x[2] * p[0] + f.y[2] * p[1] + f.z[2] * p[2] + f.o[2]];
const turn = (f: Frame, p: Vec): Vec => [f.x[0] * p[0] + f.y[0] * p[1] + f.z[0] * p[2], f.x[1] * p[0] + f.y[1] * p[1] + f.z[1] * p[2], f.x[2] * p[0] + f.y[2] * p[1] + f.z[2] * p[2]];
const compose = (a: Frame, b: Frame): Frame => ({ x: turn(a, b.x), y: turn(a, b.y), z: turn(a, b.z), o: apply(a, b.o) });
/** Placed at a point, turned about y (to the right), then x (nose up), then z. */
export function frameAt(o: Vec, yaw = 0, pitch = 0, roll = 0): Frame {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const Y: Frame = { x: [cy, 0, -sy], y: [0, 1, 0], z: [sy, 0, cy], o: [0, 0, 0] }, X: Frame = { x: [1, 0, 0], y: [0, cp, -sp], z: [0, sp, cp], o: [0, 0, 0] }, Z: Frame = { x: [cr, sr, 0], y: [-sr, cr, 0], z: [0, 0, 1], o: [0, 0, 0] };
  return { ...compose(Y, compose(X, Z)), o };
}
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossOf = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec): Vec => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** A lamp or flare to be lit by the renderer: where it is, its colour and how it blinks (src/render/road-scenes.ts). */
export type LampPattern = 'steady' | 'beacon' | 'police-a' | 'police-b' | 'hazard' | 'arrow' | 'flare' | 'work' | 'signal-ours-go' | 'signal-ours-stop' | 'signal-theirs-go' | 'signal-theirs-stop';
export interface Lamp { at: Vec; color: Vec; radiusM: number; pattern: LampPattern; phase: number; /** Colours the road around it at night, this far (metres). */ poolM?: number }

export class Shapes {
  positions: number[] = []; normals: number[] = []; uvs: number[] = []; wear: number[] = []; colors: number[] = []; indices: number[] = [];
  /** Triangles of the coarse surfaces (Swatch.coarse), of the same vertices. */
  coarse: number[] = [];
  readonly lamps: Lamp[] = [];
  /** Printed or lit panels (signs, message boards), drawn from their own texture: four corners from the lower left as read, and the way they face. */
  readonly panels: { face: string; corners: readonly [Vec, Vec, Vec, Vec]; out: Vec }[] = [];
  private frame: Frame = IDENTITY;
  /** Moves the wear along, so two of a kind do not match, metres. */
  shift: [number, number] = [0, 0];
  private u = 0; private v = 0; private shade = 1; private tile = 0; private rough = false;
  private bending: { move: (p: Vec) => Vec; frame: Frame } | null = null;
  /** Moves every vertex drawn from now on (crushed bodywork); the points are in the frame it was set in. */
  set bend(move: ((p: Vec) => Vec) | null) { this.bending = move ? { move, frame: this.frame } : null; }
  /** Where a point of the present frame ends up. */
  private put(p: Vec): Vec {
    const at = apply(this.frame, p); if (!this.bending) return at; const { move, frame: f } = this.bending, d = sub(at, f.o); return apply(f, move([dot(d, f.x), dot(d, f.y), dot(d, f.z)]));
  }
  /** Rounder shapes and small parts, from the picture quality: 0 to 2. */
  constructor(readonly detail = 1) {}
  get triangles(): number { return (this.indices.length + this.coarse.length) / 3; }
  use(name: SwatchName, shade = 1): this { const swatch: Swatch = SWATCHES[name]; this.tile = swatch.wear ?? 0; this.rough = !!swatch.coarse; [this.u, this.v] = swatchUv(name); this.shade = shade; return this; }
  within<T>(frame: Frame, draw: () => T): T { const before = this.frame; this.frame = compose(before, frame); try { return draw(); } finally { this.frame = before; } }
  at(x: number, y: number, z: number, draw: () => void, yaw = 0, pitch = 0, roll = 0): this { this.within(frameAt([x, y, z], yaw, pitch, roll), draw); return this; }
  /** A lamp, in the present frame. */
  lamp(x: number, y: number, z: number, color: Vec, radiusM: number, pattern: LampPattern, phase = 0, poolM?: number): this {
    this.lamps.push({ at: this.put([x, y, z]), color, radiusM, pattern, phase, ...(poolM ? { poolM } : {}) }); return this;
  }
  /** A sign face of this size, read by someone looking along +z (it faces -z). */
  panel(face: string, w: number, h: number, x: number, y: number, z: number): this {
    const at = (sx: number, sy: number) => apply(this.frame, [x + sx * w / 2, y + sy * h / 2, z]);
    this.panels.push({ face, corners: [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], out: turn(this.frame, [0, 0, -1]) }); return this;
  }
  /** `along` is where the vertex is on the surface, metres; left out, it is read off the side the surface faces. */
  vertex(p: Vec, n: Vec, shade = 1, along?: readonly [number, number]): number {
    if (this.tile) { const [ax, ay, az] = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])], w = along ?? (ay >= ax && ay >= az ? [p[0], p[2]] : ax >= az ? [p[2], p[1]] : [p[0], p[1]]); this.wear.push((w[0] + this.shift[0]) / this.tile, (w[1] + this.shift[1]) / this.tile); } else this.wear.push(PLAIN_UV[0], PLAIN_UV[1]);
    const at = this.put(p), m = unit(turn(this.frame, n)), s = this.shade * shade;
    this.positions.push(at[0], at[1], at[2]); this.normals.push(m[0], m[1], m[2]); this.uvs.push(this.u, this.v); this.colors.push(s, s, s, 1);
    return this.positions.length / 3 - 1;
  }
  /** A flat stain on the road between rows of points, as strong at each as its share (0 to 1). */
  stain(rows: readonly (readonly (readonly [number, number, number])[])[], y: number): this {
    const ids = rows.map(row => row.map(([x, z, strong]) => { const i = this.vertex([x, y, z], [0, 1, 0]); this.colors[i * 4 + 3] = strong; return i; })), up = turn(this.frame, [0, 1, 0]);
    for (let r = 1; r < ids.length; r++) for (let k = 1; k < ids[r]!.length; k++) { const [a, b, c, d] = [ids[r - 1]![k - 1]!, ids[r - 1]![k]!, ids[r]![k]!, ids[r]![k - 1]!]; this.face(a, b, c, up); this.face(a, c, d, up); }
    return this;
  }
  /** A triangle seen from the side `out` points to. */
  private face(a: number, b: number, c: number, out: Vec): void {
    const P = this.positions, pa: Vec = [P[a * 3]!, P[a * 3 + 1]!, P[a * 3 + 2]!], pb: Vec = [P[b * 3]!, P[b * 3 + 1]!, P[b * 3 + 2]!], pc: Vec = [P[c * 3]!, P[c * 3 + 1]!, P[c * 3 + 2]!];
    const into = this.rough ? this.coarse : this.indices; if (dot(crossOf(sub(pb, pa), sub(pc, pa)), out) < 0) into.push(a, b, c); else into.push(a, c, b); // Babylon's order, as visualIndices.
  }
  /** Flat polygon (convex), corners in order; `out` as for a face, in the present frame. */
  poly(points: readonly Vec[], out: Vec, shades?: readonly number[]): this {
    // Crumpled metal needs corners inside a panel too.
    if (this.bending && points.length === 4 && Math.hypot(...sub(points[2]!, points[0]!)) > .45) {
      const [a, b, c, d] = points as [Vec, Vec, Vec, Vec], n = [2, 5, 8][this.detail]!, s = shades ?? [1, 1, 1, 1], at = (u: number, v: number): Vec => [0, 1, 2].map(k => (a[k]! * (1 - u) + b[k]! * u) * (1 - v) + (d[k]! * (1 - u) + c[k]! * u) * v) as unknown as Vec, moved = (u: number, v: number) => this.put(at(u, v)), side = turn(this.frame, out);
      const id = (i: number, j: number) => { const u = i / n, v = j / n, e = .02; let m = crossOf(sub(moved(u + e, v), moved(u - e, v)), sub(moved(u, v + e), moved(u, v - e))); if (dot(m, side) < 0) m = [-m[0], -m[1], -m[2]]; const f = this.frame; return this.vertex(at(u, v), [dot(m, f.x), dot(m, f.y), dot(m, f.z)], (s[0]! * (1 - u) + s[1]! * u) * (1 - v) + (s[3]! * (1 - u) + s[2]! * u) * v); }, ids = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => id(i, j)));
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { this.face(ids[i]![j]!, ids[i + 1]![j]!, ids[i + 1]![j + 1]!, side); this.face(ids[i]![j]!, ids[i + 1]![j + 1]!, ids[i]![j + 1]!, side); }
      return this;
    }
    const n = turn(this.frame, out), ids = points.map((p, i) => this.vertex(p, out, shades?.[i] ?? 1));
    for (let i = 1; i + 1 < ids.length; i++) this.face(ids[0]!, ids[i]!, ids[i + 1]!, n);
    return this;
  }
  /** A box centred on a point, its edges rounded off by `bevel` where the detail allows. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, bevel = .015): this {
    const a = w / 2, b = h / 2, c = d / 2, edge = this.detail > 0 ? Math.min(bevel, a * .6, b * .6, c * .6) : 0, e = edge < [9, .0125, .0065][this.detail]! ? 0 : edge;
    const P = (sx: number, sy: number, sz: number, along: 0 | 1 | 2): Vec => [x + sx * (along === 0 ? a : a - e), y + sy * (along === 1 ? b : b - e), z + sz * (along === 2 ? c : c - e)];
    // Shade the lower edge a little: dirt and less light.
    const low = (sy: number) => sy < 0 ? .86 : 1;
    for (const s of [-1, 1]) {
      this.poly([P(s, -1, -1, 0), P(s, 1, -1, 0), P(s, 1, 1, 0), P(s, -1, 1, 0)], [s, 0, 0], [low(-1), 1, 1, low(-1)]);
      this.poly([P(-1, s, -1, 1), P(1, s, -1, 1), P(1, s, 1, 1), P(-1, s, 1, 1)], [0, s, 0], [low(s), low(s), low(s), low(s)]);
      this.poly([P(-1, -1, s, 2), P(1, -1, s, 2), P(1, 1, s, 2), P(-1, 1, s, 2)], [0, 0, s], [low(-1), low(-1), 1, 1]);
    }
    if (e > 0) {
      for (const s of [-1, 1]) for (const t of [-1, 1]) {
        this.poly([P(s, t, -1, 0), P(s, t, 1, 0), P(s, t, 1, 1), P(s, t, -1, 1)], [s, t, 0]);
        this.poly([P(s, -1, t, 0), P(s, 1, t, 0), P(s, 1, t, 2), P(s, -1, t, 2)], [s, 0, t]);
        this.poly([P(-1, s, t, 1), P(1, s, t, 1), P(1, s, t, 2), P(-1, s, t, 2)], [0, s, t]);
      }
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) this.poly([P(sx, sy, sz, 0), P(sx, sy, sz, 1), P(sx, sy, sz, 2)], [sx, sy, sz]);
    }
    return this;
  }
  /** Round shape about an axis through a point: (distance along the axis, radius) pairs; ends closed where the radius is not 0, unless `open`. `inside` shows the inner face. */
  lathe(axis: 'x' | 'y' | 'z', x: number, y: number, z: number, profile: readonly (readonly [number, number])[], sides = 16, crease = true, open = false, inside = false): this {
    const seg = Math.max(5, Math.round(sides * [.36, .85, 1.4][this.detail]!)), put = (along: number, r: number, a: number): Vec => {
      const p = Math.cos(a) * r, q = Math.sin(a) * r; return axis === 'y' ? [x + p, y + along, z + q] : axis === 'x' ? [x + along, y + p, z + q] : [x + p, y + q, z + along];
    }, dir = (along: number, r: number, a: number): Vec => { const p = Math.cos(a) * r, q = Math.sin(a) * r; return axis === 'y' ? [p, along, q] : axis === 'x' ? [along, p, q] : [p, q, along]; };
    const reach = Math.max(...profile.map(q => q[1])), slope = (i: number): readonly [number, number] => { const [h0, r0] = profile[i]!, [h1, r1] = profile[i + 1]!, l = Math.hypot(h1 - h0, r1 - r0) || 1; return [-(r1 - r0) / l, (h1 - h0) / l]; };
    for (let i = 0; i + 1 < profile.length; i++) {
      const [h0, r0] = profile[i]!, [h1, r1] = profile[i + 1]!, own = slope(i), before = !crease && i > 0 ? slope(i - 1) : own, after = !crease && i + 2 < profile.length ? slope(i + 1) : own;
      const n0: readonly [number, number] = [(own[0] + before[0]) / 2, (own[1] + before[1]) / 2], n1: readonly [number, number] = [(own[0] + after[0]) / 2, (own[1] + after[1]) / 2];
      const sign = (h1 >= h0 ? 1 : -1) * (inside ? -1 : 1), lower: number[] = [], upper: number[] = [];
      for (let k = 0; k <= seg; k++) { const a = k / seg * Math.PI * 2; lower.push(this.vertex(put(h0, r0, a), dir(n0[0] * sign, n0[1] * sign, a), 1, [a * reach, h0])); upper.push(this.vertex(put(h1, r1, a), dir(n1[0] * sign, n1[1] * sign, a), 1, [a * reach, h1])); }
      for (let k = 0; k < seg; k++) { const out = turn(this.frame, dir(own[0] * sign, own[1] * sign, (k + .5) / seg * Math.PI * 2)); if (r0 > 1e-5) this.face(lower[k]!, lower[k + 1]!, upper[k]!, out); if (r1 > 1e-5) this.face(lower[k + 1]!, upper[k + 1]!, upper[k]!, out); }
    }
    if (!open) for (const [i, s] of [[0, -1], [profile.length - 1, 1]] as const) {
      const [h, r] = profile[i]!; if (r < 1e-5) continue;
      const up = profile.at(-1)![0] >= profile[0]![0] ? s : -s, n = dir(up, 0, 0), centre = this.vertex(put(h, 0, 0), n), ring: number[] = [];
      for (let k = 0; k <= seg; k++) ring.push(this.vertex(put(h, r, k / seg * Math.PI * 2), n));
      for (let k = 0; k < seg; k++) this.face(centre, ring[k]!, ring[k + 1]!, turn(this.frame, n));
    }
    return this;
  }
  cylinder(axis: 'x' | 'y' | 'z', length: number, radius: number, x: number, y: number, z: number, sides = 14): this { return this.lathe(axis, x, y, z, [[-length / 2, radius], [length / 2, radius]], sides); }
  /** A straight bar between two points. */
  bar(a: Vec, b: Vec, radius: number, sides = 8): this {
    const d = sub(b, a), length = Math.hypot(...d), z = unit(d), x = unit(Math.abs(z[1]) > .95 ? crossOf([1, 0, 0], z) : crossOf([0, 1, 0], z)), y = crossOf(z, x);
    this.within({ x, y, z, o: a }, () => { this.lathe('z', 0, 0, 0, [[0, radius], [length, radius]], sides); }); return this;
  }
  /** Square bar between two points, `w` across (x) and `h` deep. */
  beam(a: Vec, b: Vec, w: number, h: number): this {
    const d = sub(b, a), length = Math.hypot(...d), z = unit(d), x = unit(Math.abs(z[1]) > .95 ? crossOf([0, 0, z[1] > 0 ? -1 : 1], z) : crossOf([0, 1, 0], z)), y = crossOf(z, x);
    this.within({ x, y, z, o: a }, () => { this.box(w, h, length, 0, 0, length / 2, Math.min(w, h) * .12); }); return this;
  }
  /** Side view (z forward, y up; convex, in order) drawn out to a width across x. */
  slab(outline: readonly (readonly [number, number])[], x: number, width: number): this {
    const mz = outline.reduce((sum, p) => sum + p[0], 0) / outline.length, my = outline.reduce((sum, p) => sum + p[1], 0) / outline.length;
    for (const s of [-1, 1]) this.poly(outline.map(([z, y]) => [x + s * width / 2, y, z] as const), [s, 0, 0]);
    for (let i = 0; i < outline.length; i++) {
      const [z0, y0] = outline[i]!, [z1, y1] = outline[(i + 1) % outline.length]!; let n: Vec = [0, z1 - z0, -(y1 - y0)];
      if (n[1] * ((y0 + y1) / 2 - my) + n[2] * ((z0 + z1) / 2 - mz) < 0) n = [0, -n[1], -n[2]];
      this.poly([[x - width / 2, y0, z0], [x + width / 2, y0, z0], [x + width / 2, y1, z1], [x - width / 2, y1, z1]], n);
    }
    return this;
  }
  /**
   * Smooth skin over a grid of points, rows along the body. `paintOf` picks the swatch of a cell (null leaves it open);
   * `inside` is a point the skin faces away from.
   */
  skin(rows: readonly (readonly Vec[])[], insideOf: (row: number) => Vec, paintOf: (row: number, column: number) => SwatchName | null, shadeOf: (p: Vec) => number = () => 1, creaseCos: number | ((row: number) => number) = .72): this {
    const moved = this.bending?.move; // Set in this same frame.
    const cell = (i: number, j: number) => { const a = rows[i]![j]!, b = rows[i + 1]![j]!, c = rows[i + 1]![j + 1]!, d = rows[i]![j + 1]!, bent = moved ? [a, b, c, d].map(moved) : [a, b, c, d]; let n = unit(crossOf(sub(bent[2]!, bent[0]!), sub(bent[3]!, bent[1]!))); const mid: Vec = [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4]; if (dot(n, sub(mid, insideOf(i))) < 0) n = [-n[0], -n[1], -n[2]]; return n; };
    const around = rows.map(row => { let sum = 0; return row.map((p, j) => { if (j) sum += Math.hypot(...sub(p, row[j - 1]!)); return sum; }); }), run = rows.map(row => row[0]![2]);
    const normals = rows.slice(0, -1).map((row, i) => row.slice(0, -1).map((_, j) => cell(i, j)));
    for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i]!.length; j++) {
      const name = paintOf(i, j); if (!name) continue; this.use(name);
      const own = normals[i]![j]!, crease = typeof creaseCos === 'number' ? creaseCos : creaseCos(i), corner = (r: number, c: number) => {
        // Average with the neighbouring cells that are not across a crease.
        let n: Vec = [0, 0, 0]; for (const a of [r - 1, r]) for (const b of [c - 1, c]) { const m = normals[a]?.[b]; if (m && dot(m, own) > crease) n = [n[0] + m[0], n[1] + m[1], n[2] + m[2]]; }
        const p = rows[r]![c]!; return this.vertex(p, n, shadeOf(p), [run[r]!, around[r]![c]!]);
      };
      const ids = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)], out = turn(this.frame, own);
      this.face(ids[0]!, ids[1]!, ids[2]!, out); this.face(ids[0]!, ids[2]!, ids[3]!, out);
    }
    return this;
  }
}
