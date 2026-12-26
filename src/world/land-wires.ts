/**
 * Wires over the land: the mapped transmission lines on their pylons, and wooden poles with power and
 * telephone wires along the streets, country roads and the highway through settled land. Built with the
 * other things on the land (land-things.ts); src/render/land-things.ts keeps wires a pixel wide.
 *
 * OpenStreetMap has nearly every pylon but few of the wooden poles, so where it gives none the poles
 * stand by a rule (docs/SURROUNDINGS.md): one side of every main and minor street with houses, shops or
 * farms beside it, and one side of the highway where it runs undivided through settled land.
 */
import type { Vec3 } from './geodesy';
import { LAND, STREETS } from './land-classes';
import { landHash as hash, LAND_STEP_M } from './land-map';
import type { LowWire } from './clear-of-pavement';
import { POST_UP_M, type Rgb, type ThingBuilder, type ThingsInput } from './land-things';

/** Height above the tile's anchor, only where the tile has ground. */
export type Ground = (x: number, z: number) => number | undefined;
const STEEL: Rgb = [138, 142, 146], WIRE: Rgb = [58, 60, 64], WOOD: Rgb = [102, 91, 78], CABLE: Rgb = [44, 44, 46];
/** A line of less than this is carried by wooden poles along roads. */
export const DISTRIBUTION_KV = 40;
export const STREET_POLE_STEP_M = 42;
/** A mapped pole that stands in a drawn road moves at most this far. */
const POLE_MOVE_M = 12;
/** Poles are drawn this far from the verge of the highway. */
const POLE_REACH_M = 430;
export interface HighwayPole { readonly x: number; readonly z: number; /** Height of the road here, above the tile's anchor. */ readonly roadY: number; readonly dx: number; readonly dz: number; readonly own: boolean; /** The line begins anew here. */ readonly first: boolean }

/** Points every `step` metres along a line of the map, with the way it runs. */
export function* walk(line: { x: Float64Array; z: Float64Array }, step: number, first: number): Generator<{ x: number; z: number; dx: number; dz: number; n: number }> {
  let next = first, run = 0, n = 0;
  for (let k = 1; k < line.x.length; k++) {
    const ax = line.x[k - 1]!, az = line.z[k - 1]!, dx = line.x[k]! - ax, dz = line.z[k]! - az, length = Math.hypot(dx, dz); if (!length) continue;
    for (; next < run + length; next += step) { const t = (next - run) / length; yield { x: ax + dx * t, z: az + dz * t, dx: dx / length, dz: dz / length, n: n++ }; }
    run += length;
  }
}

/** Where the ground of this tile ends between a point on it and one that is not, and the height there; the tile beyond finds the same. */
export function edgeBetween(from: { x: number; z: number }, to: { x: number; z: number }, ground: Ground): { x: number; z: number; y: number; t: number } | null {
  let a = 0, b = 1, y = ground(from.x, from.z); if (y === undefined) return null;
  for (let k = 0; k < 9; k++) { const t = (a + b) / 2, h = ground(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t); if (h === undefined) b = t; else { a = t; y = h; } }
  return { x: from.x + (to.x - from.x) * a, z: from.z + (to.z - from.z) * a, y, t: a };
}
/** One wire between two points (relative to the anchor), hanging `sag` in the middle; the last share of it may belong to the next tile. */
function hang(out: ThingBuilder, a: Vec3, b: Vec3, sag: number, steps: number, half: number, rgb: Rgb, until = 1): void {
  let from = a;
  for (let i = 1; i <= steps; i++) { const t = until * i / steps, k = i / steps, to = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k - 4 * sag * t * (1 - t) + 4 * sag * until * (1 - until) * k, z: a.z + (b.z - a.z) * k }; out.line(from, to, half, rgb, true); from = to; }
}

/** Pylons at the line's own points, wires between them hanging in a curve. */
export function powerLine(out: ThingBuilder, points: readonly { x: number; z: number; y: number | undefined }[], kilovolts: number, anchor: Readonly<Vec3>, ground: Ground, here: (x: number, z: number) => boolean, lowWire: LowWire): void {
  const large = kilovolts >= 110, high = kilovolts >= 400 ? 46 : kilovolts >= 200 ? 38 : large ? 28 : 17, arm = large ? high * .21 : 1.6, tops: ({ x: number; y: number; z: number }[] | null)[] = [];
  points.forEach((p, k) => {
    const before = points[Math.max(0, k - 1)]!, after = points[Math.min(points.length - 1, k + 1)]!, n = Math.hypot(after.x - before.x, after.z - before.z) || 1, sx = (after.z - before.z) / n, sz = -(after.x - before.x) / n;
    if (p.y === undefined) { tops.push(null); return; }
    const X = p.x - anchor.x, Z = p.z - anchor.z, y = p.y, wires = large ? [-1, 0, 1] : [-1, 1]; tops.push(wires.map(w => ({ x: X + sx * arm * w, y: y + high * (large ? .8 : .97), z: Z + sz * arm * w })));
    if (!here(p.x, p.z)) return;
    out.begin(X, Z, false, true);
    if (!large) { out.solid(X, y, Z, 0, .17, POST_UP_M); out.line({ x: X, y: y - 1, z: Z }, { x: X, y: y + high, z: Z }, .16, WOOD); out.line({ x: X - sx * arm, y: y + high * .97, z: Z - sz * arm }, { x: X + sx * arm, y: y + high * .97, z: Z + sz * arm }, .07, WOOD); return; }
    const foot = high * .11, waist = y + high * .62, neck = high * .025, fx = -sz, fz = sx;
    for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const) {
      const base = { x: X + (sx * a + fx * b) * foot, y: y - 1, z: Z + (sz * a + fz * b) * foot }, mid = { x: X + (sx * a + fx * b) * neck, y: waist, z: Z + (sz * a + fz * b) * neck };
      // A leg leans inward; a car meets its lowest part.
      out.solid(base.x + (mid.x - base.x) * .03, y, base.z + (mid.z - base.z) * .03, 0, .24, 3.5);
      out.line(base, mid, .13, STEEL, true); out.line(mid, { x: X, y: y + high, z: Z }, .1, STEEL, true);
      const [c, d] = [-b, a], other = { x: X + (sx * c + fx * d) * foot * .62, y: y + high * .24, z: Z + (sz * c + fz * d) * foot * .62 }; out.line(base, other, .06, STEEL, true); out.line({ x: X + (sx * a + fx * b) * foot * .62, y: other.y, z: Z + (sz * a + fz * b) * foot * .62 }, { x: X + (sx * c + fx * d) * foot * .3, y: y + high * .46, z: Z + (sz * c + fz * d) * foot * .3 }, .06, STEEL, true);
    }
    for (const w of [-1, 1]) for (const h of kilovolts >= 200 ? [.8, .92] : [.8]) { const reach = arm * (h > .85 ? .62 : 1), tip = { x: X + sx * w * reach, y: y + high * h, z: Z + sz * w * reach }; out.line({ x: X, y: y + high * (h + .035), z: Z }, tip, .09, STEEL, true); out.line({ x: X, y: y + high * (h - .02), z: Z }, tip, .09, STEEL, true); }
  });
  for (let k = 1; k < points.length; k++) {
    const p = tops[k - 1], q = tops[k], mx = (points[k - 1]!.x + points[k]!.x) / 2, mz = (points[k - 1]!.z + points[k]!.z) / 2; if (!p || !q || !here(mx, mz)) continue;
    const low = (a: Vec3, b: Vec3) => { const span = Math.hypot(b.x - a.x, b.z - a.z), sag = Math.min(14, span * span / 9000), n = Math.max(4, Math.ceil(span / 6)); for (let i = 0; i <= n; i++) { const t = i / n; if (lowWire(a.x + (b.x - a.x) * t + anchor.x, a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t), a.z + (b.z - a.z) * t + anchor.z)) return true; } return false; };
    if (p.some((a, w) => low(a, q[w]!))) continue;
    out.begin(mx - anchor.x, mz - anchor.z, false);
    p.forEach((a, w) => { const b = q[w]!, span = Math.hypot(b.x - a.x, b.z - a.z), sag = Math.min(14, span * span / 9000), steps = Math.max(2, Math.min(6, Math.round(span / 45))); let from = a; for (let i = 1; i <= steps; i++) { const t = i / steps, to = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t), z: a.z + (b.z - a.z) * t }; out.line(from, to, .018, WIRE, true); from = to; } });
  }
}


interface Pole { readonly x: number; readonly z: number; readonly y: number | undefined; readonly dx: number; readonly dz: number; readonly own: boolean; readonly high: number }
/** Poles this near to the road are round, tapered trunks; the ones beyond are drawn as lines. */
const ROUND_POLE_M = 45;
/** A wooden pole: three power wires on its cross-arm and the telephone cable below; a transformer on some. */
function woodenPole(out: ThingBuilder, p: Pole, y: number, anchor: Readonly<Vec3>, round: boolean): void {
  const X = p.x - anchor.x, Z = p.z - anchor.z, sx = p.dz, sz = -p.dx, seed = hash(Math.round(p.x), Math.round(p.z), 131); out.begin(X, Z, true, true); out.solid(X, y, Z, 0, .17, POST_UP_M);
  // The line inside a round pole keeps it a pixel wide far off.
  out.line({ x: X, y: y - .8, z: Z }, { x: X, y: y + p.high, z: Z }, round ? .07 : .14, WOOD);
  if (round) {
    const rings = [[-.8, .175], [.35, .17], [2.4, .16], [p.high * .55, .14], [p.high, .105]].map(([up, wide]) => Array.from({ length: 7 }, (_, k) => { const a = k / 7 * Math.PI * 2; return [X + Math.cos(a) * wide!, y + up!, Z + Math.sin(a) * wide!] as const; }));
    // Dark with creosote at the foot, weathered to grey above, no two sides quite alike.
    out.skin(rings, (ring, side) => { const shade = (ring < 1 ? .8 : ring < 2 ? 1.15 : 1.4) * (.86 + .28 * hash(side, Math.round(p.x), 139)); return [Math.round(WOOD[0] * shade), Math.round(WOOD[1] * shade), Math.round(WOOD[2] * shade)]; });
    for (const off of [-1.05, 0, 1.05]) out.drum(X + sx * off, y + p.high - (off ? .4 : 0), Z + sz * off, .045, .16, [96, 78, 66], [96, 78, 66], .01, 5, 0);
  }
  const arm = y + p.high - .45; out.line({ x: X - sx * 1.15, y: arm, z: Z - sz * 1.15 }, { x: X + sx * 1.15, y: arm, z: Z + sz * 1.15 }, .055, WOOD);
  if (seed < .2) out.drum(X + sx * .42, y + p.high - 2.6, Z + sz * .42, .27, 1, [150, 154, 156], [150, 154, 156], .06, 7, 0);
}
/** The wires from one pole to the next, or to the edge of the tile when the next stands beyond it. */
function span(out: ThingBuilder, p: Pole, q: Pole, anchor: Readonly<Vec3>, ground: Ground, lowWire: LowWire): void {
  const mine = p.y !== undefined ? p : q, other = mine === p ? q : p; if (mine.y === undefined) return;
  const length = Math.hypot(q.x - p.x, q.z - p.z); if (length > 130) return;
  let end = { x: other.x, z: other.z, y: other.y, t: 1 } as { x: number; z: number; y: number | undefined; t: number };
  if (other.y === undefined) { const edge = edgeBetween(mine, other, ground); if (!edge) return; end = edge; }
  const sag = length * length / 2600, sx = p.dz, sz = -p.dx, ux = q.dz, uz = -q.dx, near = mine === p ? [sx, sz] as const : [ux, uz] as const, far = mine === p ? [ux, uz] as const : [sx, sz] as const, low = sag * 4 * end.t * (1 - end.t);
  // A line does not cross a flyover at a car's height.
  for (let k = 0, n = Math.max(6, Math.ceil(length / 4)); k <= n; k++) { const t = k / n * end.t, y = mine.y + (end.y! - mine.y) * k / n + mine.high + (other.high - mine.high) * t - 4 * sag * t * (1 - t), x = mine.x + (other.x - mine.x) * t, z = mine.z + (other.z - mine.z) * t; if (lowWire(x, y, z) || lowWire(x, y - 4, z)) return; }
  out.begin(mine.x - anchor.x, mine.z - anchor.z, true);
  for (const [off, drop, half, rgb] of [[-1.05, .35, .011, WIRE], [0, -.12, .011, WIRE], [1.05, .35, .011, WIRE], [0, 4, .03, CABLE]] as const) {
    const cx = near[0] + (far[0] - near[0]) * end.t, cz = near[1] + (far[1] - near[1]) * end.t;
    hang(out, { x: mine.x - anchor.x + near[0] * off, y: mine.y + mine.high - drop, z: mine.z - anchor.z + near[1] * off }, { x: end.x - anchor.x + cx * off, y: end.y! + mine.high + (other.high - mine.high) * end.t - drop - low, z: end.z - anchor.z + cz * off }, sag, 3, half, rgb, end.t);
  }
}
const SERVED: ReadonlySet<number> = new Set([LAND.residential, LAND.commercial, LAND.industrial, LAND.civic, LAND.farmyard, LAND.field, LAND.pasture, LAND.orchard, LAND.vineyard, LAND.greenhouses, LAND.nursery, LAND.parking]);
/** The mapped wooden lines, and the lines that the map leaves out: along the streets and roads of settled land, and along the highway. */
export function poleLines({ cells, use, bounds, beyondVerge, taken, clearing, lowWire, anchor, highwayPoles }: ThingsInput, out: ThingBuilder, ground: Ground): void {
  const run = (poles: readonly Pole[], spans = true) => poles.forEach((p, k) => { if (p.own && p.y !== undefined) woodenPole(out, p, p.y, anchor, beyondVerge(p.x, p.z) < ROUND_POLE_M); const q = poles[k + 1]; if (spans && q && (p.own || q.own)) span(out, p, q, anchor, ground, lowWire); });
  // What the map gives, as points every 40 m: no line of the game's own stands beside it.
  const mapped = new Set<string>(), key = (x: number, z: number) => `${Math.floor(x / 40)},${Math.floor(z / 40)}`, given = (x: number, z: number) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (mapped.has(key(x + a * 40, z + b * 40))) return true; return false; };
  for (const cell of cells) for (const [kilovolts, flat] of cell.data.power) {
    if (kilovolts >= DISTRIBUTION_KV) continue;
    const at: { x: number; z: number }[] = []; let a = 0, b = 0; for (let k = 0; k < flat.length; k += 2) { a += flat[k]!; b += flat[k + 1]!; const p = { x: cell.x + a * LAND_STEP_M, z: cell.z + b * LAND_STEP_M }; at.push(clearing(p.x, p.z, POLE_MOVE_M) ?? p); }
    run(at.map(({ x, z }, k): Pole => {
      const p = at[Math.max(0, k - 1)]!, q = at[Math.min(at.length - 1, k + 1)]!, n = Math.hypot(q.x - p.x, q.z - p.z) || 1; if (k) { const o = at[k - 1]!, m = Math.max(1, Math.ceil(Math.hypot(x - o.x, z - o.z) / 40)); for (let i = 0; i <= m; i++) mapped.add(key(o.x + (x - o.x) * i / m, o.z + (z - o.z) * i / m)); }
      const own = x >= cell.x && x < cell.x + 4096 && z >= cell.z && z < cell.z + 4096, away = beyondVerge(x, z);
      return { x, z, y: ground(x, z), dx: (q.x - p.x) / n, dz: (q.z - p.z) / n, own: own && away > 0 && away < 1200 && !!clearing(x, z, 0), high: kilovolts ? 11.5 : 8.5 };
    }));
  }
  let line: Pole[] = [];
  for (const p of highwayPoles) {
    if (p.first) { run(line); line = []; }
    if (given(p.x, p.z) || taken(p.x, p.z)) continue;
    // A pole beside a bank reaches as high as its neighbours over the road, within what a pole can be.
    const y = ground(p.x, p.z), high = Math.min(17, Math.max(10, p.roadY + 11 - (y ?? p.roadY))); line.push({ x: p.x, z: p.z, y, dx: p.dx, dz: p.dz, own: p.own, high });
  }
  run(line);
  for (const cell of cells) cell.streets.forEach((street, s) => {
    const [kind] = cell.data.streets[s]!; if ((kind !== STREETS.major && kind !== STREETS.minor) || street.x1 < bounds.x0 || street.x0 > bounds.x1 || street.z1 < bounds.z0 || street.z0 > bounds.z1) return;
    let poles: Pole[] = [];
    for (const p of walk(street, STREET_POLE_STEP_M, 9)) {
      // Always the side toward the north or, on streets that run north, the west: a street cut into pieces keeps its side.
      const side = Math.abs(p.dx) > .38 ? Math.sign(p.dx) : -Math.sign(p.dz || 1), off = street.half + 2.6, x = p.x - p.dz * side * off, z = p.z + p.dx * side * off, away = beyondVerge(x, z);
      const settled = away > 9 && away < POLE_REACH_M && (SERVED.has(use.at(p.x + p.dz * (street.half + 16), p.z - p.dx * (street.half + 16))) || SERVED.has(use.at(p.x - p.dz * (street.half + 16), p.z + p.dx * (street.half + 16))));
      // Newer neighbourhoods have their wires underground.
      if (!settled || (kind === STREETS.minor && use.at(x - p.dz * side * 12, z + p.dx * side * 12) === LAND.residential && hash(Math.floor(x / 420), Math.floor(z / 420), 137) < .3)) { run(poles); poles = []; continue; }
      if (given(x, z) || taken(x, z) || use.at(x, z) === LAND.water) continue;
      poles.push({ x, z, y: ground(x, z), dx: p.dx, dz: p.dz, own: x >= cell.x && x < cell.x + 4096 && z >= cell.z && z < cell.z + 4096, high: kind === STREETS.major ? 12.5 : 11 });
    }
    run(poles);
  });
}
