/**
 * Lays the mapped land beside the highway as the game draws it. The drawn highway is not exactly where the real one
 * is (one carriageway follows the map, the other is mirrored across a narrow median: 20 to 60 m off through the Fraser
 * Valley), and its ramps and crossroads are moved over to it (src/world/road-links.ts, sideShift). Everything else
 * that has to fit them moves by the same rule here: streets, lots, houses, lamps, fences and lines. Water, shores and
 * rock stay: they belong to the heights of the land.
 *
 * It also makes the streets one network with the built roads: a street is not painted where a built one lies, nor under
 * the highway; and what the game does not build of a mapped road (the rest of a long ramp, a small bridge, a link left
 * out) is painted, so that no road ends where the map goes on.
 */
import { LAND, STREETS } from '../../src/world/land-classes';
import { LAND_CELL_M, LAND_STEP_M, type LandCell } from '../../src/world/land-map';
import { frameAt } from '../../src/world/interchanges';
import { besideDrawnHighway, groupIndex, highwaySide, linkPlans, type LinkIndex, type LinkPlan } from '../../src/world/road-links';
import type { WorldRoute } from '../../src/world/route';
import { looseEnds, mapEnds } from './loose-ends';

export interface MappedRoad { id: number; tags: Readonly<Record<string, string>>; points: ReadonlyArray<readonly [number, number, number]> }
type XZ = readonly [number, number];
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
export interface FitCounts { moved: number; most: number; hidden: number; added: number; joined: number; pieces: number; bridges: number }

/** What the land's own shape decides stays where it is. */
const FIXED: ReadonlySet<number> = new Set([LAND.water, LAND.wetland, LAND.sand, LAND.rock, LAND.glacier]);
/** Lines get a point this often before they are bent, and are thinned to this afterwards. */
const DENSE_M = 14, THIN_M = .4;
/** The painted street runs on this far under a built road's open end. */
const UNDER_M = 9;
/** A street this near the middle of another one is that street. */
const SAME_M = 3.6;
/** Water a painted road may cross: a brook in a culvert, not a river. */
const CULVERT_M = 26;

const hypot = (x: number, z: number) => Math.sqrt(x * x + z * z);
/** Follow land-map's scan conversion across all rings. An odd number
 * of crossings means a missing shoreline, so the row has no water fill. */
export function wetRow(rings: readonly (readonly XZ[])[], x: number, z: number): boolean {
  let odd = false, inside = false;
  for (const ring of rings) for (let i = 1; i < ring.length; i++) {
    const [ax, az] = ring[i - 1]!, [bx, bz] = ring[i]!;
    if ((az > z) === (bz > z)) continue;
    odd = !odd;
    if (x < ax + (z - az) / (bz - az) * (bx - ax)) inside = !inside;
  }
  return !odd && inside;
}

export function unpack(flat: readonly number[], x0: number, z0: number): XZ[] { const out: XZ[] = []; let a = 0, b = 0; for (let k = 0; k < flat.length; k += 2) { a += flat[k]!; b += flat[k + 1]!; out.push([x0 + a * LAND_STEP_M, z0 + b * LAND_STEP_M]); } return out; }
export function pack(points: readonly XZ[], x0: number, z0: number): number[] { const out: number[] = []; let a = 0, b = 0, first = true; for (const [x, z] of points) { const u = Math.round((x - x0) / LAND_STEP_M), v = Math.round((z - z0) / LAND_STEP_M); if (!first && u === a && v === b) continue; out.push(u - a, v - b); a = u; b = v; first = false; } return out; }
function dense(p: readonly XZ[], step = DENSE_M): XZ[] { const out: XZ[] = [p[0]!]; for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1]!, [bx, bz] = p[i]!, n = Math.max(1, Math.ceil(hypot(bx - ax, bz - az) / step)); for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); } return out; }
function thin(p: readonly XZ[], tolerance = THIN_M): XZ[] {
  if (p.length < 3) return [...p];
  const keep = new Uint8Array(p.length), stack: Array<[number, number]> = []; keep[0] = keep[p.length - 1] = 1;
  if (hypot(p[0]![0] - p.at(-1)![0], p[0]![1] - p.at(-1)![1]) < .01) { let far = 0, most = -1; p.forEach((q, i) => { const d = hypot(q[0] - p[0]![0], q[1] - p[0]![1]); if (d > most) { most = d; far = i; } }); keep[far] = 1; stack.push([0, far], [far, p.length - 1]); } else stack.push([0, p.length - 1]);
  while (stack.length) {
    const [a, b] = stack.pop()!; if (b - a < 2) continue; const [ax, az] = p[a]!, dx = p[b]![0] - ax, dz = p[b]![1] - az, l = hypot(dx, dz); let best = -1, at = a;
    for (let k = a + 1; k < b; k++) { const px = p[k]![0] - ax, pz = p[k]![1] - az, d = l > 0 ? Math.abs(px * dz - pz * dx) / l : hypot(px, pz); if (d > best) { best = d; at = k; } }
    if (best > tolerance) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i]);
}
const lengthOf = (p: readonly XZ[]) => p.reduce((n, q, i) => i ? n + hypot(q[0] - p[i - 1]![0], q[1] - p[i - 1]![1]) : 0, 0);

/** The road's stations by square, for the one nearest a place. */
export class Stations {
  private readonly cells = new Map<string, Array<{ s: number; x: number; z: number }>>();
  constructor(readonly route: WorldRoute) { for (let s = 0; s <= route.length; s += 25) { const p = route.sample(s), k = `${Math.floor(p.x / 400)},${Math.floor(p.z / 400)}`, list = this.cells.get(k); if (list) list.push({ s, x: p.x, z: p.z }); else this.cells.set(k, [{ s, x: p.x, z: p.z }]); } }
  /** Chainage of the station nearest a place, or null beyond `reach`. */
  near(x: number, z: number, reach = 1300): { s: number; far: number } | null {
    const i = Math.floor(x / 400), j = Math.floor(z / 400), rings = Math.ceil(reach / 400); let best = reach * reach, s = -1;
    for (let r = 0; r <= rings; r++) { if (s >= 0 && (r - 1) * 400 > Math.sqrt(best)) break; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b += Math.abs(a) === r ? 1 : 2 * r || 1) for (const p of this.cells.get(`${i + a},${j + b}`) ?? []) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; s = p.s; } } }
    return s < 0 ? null : { s, far: Math.sqrt(best) };
  }
}

/** Where mapped things stand beside one section's highway as drawn, and what is built there. */
export class LandFit {
  private readonly stations: Stations; private readonly built: Array<{ index: LinkIndex; box: readonly [number, number, number, number]; }> = [];
  constructor(readonly route: WorldRoute) {
    this.stations = new Stations(route);
    for (const plan of linkPlans(route)) { const box: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity]; for (const link of plan.links) for (const r of link.rows) { box[0] = Math.min(box[0], r.x - 40); box[1] = Math.max(box[1], r.x + 40); box[2] = Math.min(box[2], r.z - 40); box[3] = Math.max(box[3], r.z + 40); } this.built.push({ index: groupIndex(plan), box }); }
  }
  /** A mapped place beside the drawn highway. */
  place([x, z]: XZ): XZ { const at = this.stations.near(x, z); if (!at) return [x, z]; const q = besideDrawnHighway(this.route, x, z, at.s, 90); return q.moved ? [q.x, q.z] : [x, z]; }
  /** Chainage near a mapped place, or null where the land ends. */
  near([x, z]: XZ): number | null { return this.stations.near(x, z)?.s ?? null; }
  /** Whether a street whose middle passes here in direction (tx, tz) is a built road's own, a stretch of the highway, or on its pavement. */
  covered([x, z]: XZ, tx: number, tz: number): boolean {
    const at = this.stations.near(x, z, 140);
    if (at) {
      const p = this.route.project(x, z, at.s, 90), f = frameAt(this.route, p.chainage), right = highwaySide(this.route, p.chainage, 1), left = highwaySide(this.route, p.chainage, -1), along = Math.abs(tx * f.tx + tz * f.tz) > .94;
      if (p.chainage > 0 && p.chainage < this.route.length && p.lateral < right.paved + (along ? 1.5 : .5) && p.lateral > left.paved - (along ? 1.5 : .5)) return true;
    }
    for (const { index, box } of this.built) {
      if (x < box[0] || x > box[1] || z < box[2] || z > box[3]) continue;
      for (const [ox, oz] of [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]] as const) for (const hit of index.at(x + ox, z + oz)) {
        const { kind } = hit.plan.spec; if (kind === 'path' || kind === 'rail') continue;
        if (Math.abs(tx * -hit.row.nz + tz * hit.row.nx) < .8 && !(hit.row.right - hit.row.left > 14)) continue;
        if (!openEnd(hit.plan, hit.row.u)) return true;
      }
    }
    return false;
  }
  /** The parts of a street that are painted. */
  painted(line: readonly XZ[]): XZ[][] {
    const p = dense(line, 4), out: XZ[][] = []; let now: XZ[] | null = null;
    const hidden = p.map((q, i) => { const a = p[Math.max(0, i - 1)]!, b = p[Math.min(p.length - 1, i + 1)]!, l = hypot(b[0] - a[0], b[1] - a[1]) || 1; return this.covered(q, (b[0] - a[0]) / l, (b[1] - a[1]) / l); });
    // It runs on a little under the pavement it meets, so that nothing is left bare between the two.
    p.forEach((q, i) => { if (hidden[i]) { if (now) now.push(q, ...p[i + 1] && hidden[i + 1] ? [p[i + 1]!] : []); now = null; return; } if (!now) { out.push(now = []); if (i > 1 && hidden[i - 2]) now.push(p[i - 2]!); if (i) now.push(p[i - 1]!); } now.push(q); });
    return out.filter(part => part.length > 1);
  }
}
/** Whether a place along a built road is its last few metres at an end where the map goes on. */
function openEnd(plan: LinkPlan, u: number): boolean {
  const { spec, rows } = plan, end = rows.at(-1)!.u; if (!spec.goesOn) return false;
  return u < UNDER_M && !spec.startsOn && !spec.leaves && spec.meets !== 'start' || u > end - UNDER_M && !spec.endsOn && !spec.joins && spec.meets !== 'end';
}

/** Clips an area's outline to a box, points outside moved onto its edge (land-common.mjs, clampOutline). */
type Clamp = (points: readonly XZ[], x0: number, z0: number, x1: number, z1: number) => XZ[];
type ClipLine = (points: readonly XZ[], x0: number, z0: number, x1: number, z1: number) => XZ[][];
const area = (p: readonly XZ[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const [ax, az] = p[i]!, [bx, bz] = p[(i + 1) % p.length]!; a += ax * bz - bx * az; } return Math.abs(a / 2); };

/** One section's land cells as mapped, turned into those the game reads. */
export function fitLand(route: WorldRoute, mapped: Readonly<Record<string, LandCell>>, roads: readonly MappedRoad[], cut: { clamp: Clamp; clipLine: ClipLine }): { cells: Record<string, LandCell>; counts: FitCounts } {
  const fit = new LandFit(route), counts: FitCounts = { moved: 0, most: 0, hidden: 0, added: 0, joined: 0, pieces: 0, bridges: 0 }, out: Record<string, Mutable<LandCell>> = {};
  // Highway 1 itself is drawn from the game's own road, whichever line it is mapped on: here it is painted nowhere.
  const highway = new Map<string, Array<readonly [XZ, XZ]>>(), hw = (v: number) => Math.floor(v / 60);
  for (const road of roads) if (isHighway1(road.tags)) {
    const line = road.points.map(([lat, lon]): XZ => { const p = route.frame.toLocal({ lat, lon, height: 0 }); return [p.x, p.z]; }), at = fit.near(line[line.length >> 1]!); if (at === null) continue;
    const height = route.sample(at).height, own = road.points.map(([lat, lon]): XZ => { const p = route.frame.toLocal({ lat, lon, height }); return [p.x, p.z]; }); let hint = at;
    const beside = own.map(([x, z]) => { const p = route.project(x, z, hint, 900); hint = p.chainage; return p; });
    for (let i = 1; i < own.length; i++) { const a = own[i - 1]!, b = own[i]!, p = beside[i - 1]!, q = beside[i]!; if (Math.abs(q.lateral) > 260 || Math.abs(q.lateral - p.lateral) > .8 * hypot(b[0] - a[0], b[1] - a[1])) continue; for (let x = hw(Math.min(a[0], b[0]) - 5); x <= hw(Math.max(a[0], b[0]) + 5); x++) for (let z = hw(Math.min(a[1], b[1]) - 5); z <= hw(Math.max(a[1], b[1]) + 5); z++) { const k = `${x},${z}`, had = highway.get(k); if (had) had.push([a, b]); else highway.set(k, [[a, b]]); } }
  }
  const offHighway = (line: readonly XZ[]): XZ[][] => {
    const p = dense(line, 6), parts: XZ[][] = []; let now: XZ[] | null = null, cut = false;
    const own = p.map((q, i) => {
      const u = p[Math.max(0, i - 1)]!, v = p[Math.min(p.length - 1, i + 1)]!, l = hypot(v[0] - u[0], v[1] - u[1]) || 1;
      return (highway.get(`${hw(q[0])},${hw(q[1])}`) ?? []).some(([a, b]) => { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / l2)); return hypot(q[0] - a[0] - dx * t, q[1] - a[1] - dz * t) < 2 && Math.abs((v[0] - u[0]) * dx + (v[1] - u[1]) * dz) / l / Math.sqrt(l2) > .97; });
    });
    // A road that only crosses the mapped line at a slant is no part of it.
    for (let i = 0; i < own.length;) { if (!own[i]) { i++; continue; } let j = i; while (j < own.length && own[j]) j++; if (j - i < 6 && j - i < own.length) own.fill(false, i, j); i = j; }
    p.forEach((q, i) => { if (own[i]) { now = null; cut = true; return; } if (!now) parts.push(now = []); now.push(q);
    });
    return cut ? parts.filter(r => r.length > 2) : [[...line]];
  };
  /** `all`: a piece of a larger outline, whose ends have to stay on the ends of the pieces beside it. */
  const bend = (p: readonly XZ[], all = false): { points: XZ[]; most: number } => {
    let most = 0; const points = dense(p).map(q => { const r = fit.place(q); most = Math.max(most, hypot(r[0] - q[0], r[1] - q[1])); return r; });
    counts.most = Math.max(counts.most, most); return most < .3 ? { points: all ? [p.length > 1 ? points[0]! : p[0]!, ...p.slice(1, -1), ...p.length > 1 ? [points.at(-1)!] : []] : [...p], most: 0 } : { points: thin(points), most };
  };
  interface Piece { record: LandCell['land'][number]; rings: XZ[][]; size: number; most: number; from: string }
  const pieces = new Map<string, Piece[]>(), streets: Array<{ line: XZ[]; half: number }> = [];
  for (const [key, cell] of Object.entries(mapped)) {
    const x0 = cell.i * LAND_CELL_M, z0 = cell.j * LAND_CELL_M;
    pieces.set(key, cell.land.map(record => { const rings = record[1].map(o => unpack(o, x0, z0)); if (FIXED.has(record[0])) return { record, rings, size: 0, most: 0, from: key }; let most = 0; const moved = rings.map(r => { const b = bend(r, true); most = Math.max(most, b.most); return b.points; }); return { record, rings: most ? moved : rings, size: rings.reduce((n, r) => n + area(r), 0), most, from: key }; }));
    const line = (flat: readonly number[]) => { const b = bend(unpack(flat, x0, z0)); if (b.most) counts.moved++; return b.points; };
    const made: Mutable<LandCell> = { ...cell, land: [], streets: cell.streets.flatMap(([kind, half, gravel, flat, lit]) => {
      const own = unpack(flat, x0, z0), parts = offHighway(own).flatMap(piece => { const b = bend(piece); if (b.most) counts.moved++; streets.push({ line: b.points, half: half / 10 }); return fit.painted(b.points); }); counts.hidden += lengthOf(own) - parts.reduce((n, p) => n + lengthOf(p), 0);
      return parts.map(p => [kind, half, gravel, pack(thin(p), x0, z0), ...(lit === undefined ? [] : [lit])] as unknown as LandCell['streets'][number]).filter(s => s[3].length > 2);
    }) };
    made.rails = cell.rails.map(([siding, bridge, flat, ...run]) => [siding, bridge, pack(line(flat), x0, z0), ...run] as unknown as LandCell['rails'][number]);
    made.power = cell.power.map(([kv, flat]) => [kv, pack(unpack(flat, x0, z0).map(p => fit.place(p)), x0, z0)] as const);
    if (cell.barriers) made.barriers = cell.barriers.map(([kind, high, flat]) => [kind, high, pack(line(flat), x0, z0)] as const).filter(b => b[2].length > 2);
    const stand = (x: number, z: number): [number, number] => { const q = fit.place([x0 + x * LAND_STEP_M, z0 + z * LAND_STEP_M]); return [Math.round((q[0] - x0) / LAND_STEP_M), Math.round((q[1] - z0) / LAND_STEP_M)]; };
    made.buildings = cell.buildings.map(([x, z, ...rest]) => [...stand(x, z), ...rest] as unknown as LandCell['buildings'][number]);
    made.things = cell.things.map(([kind, x, z, ...rest]) => [kind, ...stand(x, z), ...rest] as unknown as LandCell['things'][number]);
    out[key] = made;
  }
  // Areas. A cell takes in what moved over its edge from the cells round it; each piece reaches 32 m past its own cell, so the pieces overlap.
  for (const [key, cell] of Object.entries(mapped)) {
    const x0 = cell.i * LAND_CELL_M, z0 = cell.j * LAND_CELL_M, x1 = x0 + LAND_CELL_M, z1 = z0 + LAND_CELL_M, list = [...pieces.get(key)!];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const piece of a || b ? pieces.get(`${cell.i + a},${cell.j + b}`) ?? [] : []) {
      // An outline in several open pieces is only whole in its own cell.
      if (piece.most < 1 || piece.rings.length > 1 || hypot(piece.rings[0]![0]![0] - piece.rings[0]!.at(-1)![0], piece.rings[0]![0]![1] - piece.rings[0]!.at(-1)![1]) > .5) continue;
      const rings = piece.rings.map(r => cut.clamp(r, x0 - 32, z0 - 32, x1 + 32, z1 + 32)).filter(r => r.length > 2), size = rings.reduce((n, r) => n + area(r), 0); if (size < 60) continue;
      // Only what lies on the strip that its own part here left bare: on the far side of the shared edge it is already.
      if (!rings.some(r => r.some(([x, z]) => x > x0 - 31 && x < x1 + 31 && z > z0 - 31 && z < z1 + 31))) continue;
      let at = list.findIndex(p => p.record[0] === LAND.water || p.size && p.size < piece.size); if (at < 0) at = list.length; list.splice(at, 0, { ...piece, rings }); counts.pieces++;
    }
    out[key]!.land = list.map(p => p.most || p.from !== key ? [p.record[0], p.rings.map(r => pack(cut.clamp(r, x0 - 32, z0 - 32, x1 + 32, z1 + 32), x0, z0)).filter(r => r.length > 2), ...p.record.slice(2)] as unknown as LandCell['land'][number] : p.record).filter(l => l[1].length);
  }
  // Mapped roads that are neither built nor painted: the rest of a ramp, small bridges, links left out.
  const near = new Map<string, Array<{ a: XZ; b: XZ }>>(), square = (v: number) => Math.floor(v / 40);
  const know = (line: readonly XZ[]) => { for (let i = 1; i < line.length; i++) { const a = line[i - 1]!, b = line[i]!, seg = { a, b }; for (let x = square(Math.min(a[0], b[0]) - 6); x <= square(Math.max(a[0], b[0]) + 6); x++) for (let z = square(Math.min(a[1], b[1]) - 6); z <= square(Math.max(a[1], b[1]) + 6); z++) { const k = `${x},${z}`, had = near.get(k); if (had) had.push(seg); else near.set(k, [seg]); } } };
  for (const s of streets) know(s.line);
  const known = (q: XZ, tx: number, tz: number) => (near.get(`${square(q[0])},${square(q[1])}`) ?? []).some(({ a, b }) => { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / l2)); return hypot(q[0] - a[0] - dx * t, q[1] - a[1] - dz * t) < SAME_M && Math.abs(tx * dx + tz * dz) / Math.sqrt(l2) > .85; });
  const water = Object.values(mapped).flatMap(cell => cell.land.filter(l => l[0] === LAND.water).map(l => { const rings = l[1].map(o => unpack(o, cell.i * LAND_CELL_M, cell.j * LAND_CELL_M)), xs = rings.flat().map(p => p[0]), zs = rings.flat().map(p => p[1]); return { rings, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; }));
  const wet = ([x, z]: XZ) => water.some(w =>
    x >= w.x0 && x <= w.x1 && z >= w.z0 && z <= w.z1 && wetRow(w.rings, x, z));
  // Streets that the map carries over a river: their bridge is drawn from bank to bank (src/world/land-bridges.ts), whole, in the cell of its middle.
  const carried = new Set<MappedRoad>();
  for (const { ways, line, width } of streetBridges(roads.filter(r => paintedRoad(r.tags)), r => { const p = r.points[r.points.length >> 1]!, q = route.frame.toLocal({ lat: p[0], lon: p[1], height: 0 }), at = fit.near([q.x, q.z]); if (at === null) return null; const height = route.sample(at).height; return r.points.map(([lat, lon]) => { const p = route.frame.toLocal({ lat, lon, height }); return fit.place([p.x, p.z]); }); })) {
    const p = dense(line, 4); let longest = 0, now = 0; for (const q of p) { now = wet(q) ? now + 4 : 0; longest = Math.max(longest, now); }
    // Not what is painted or built already, nor what crosses the highway: that is the game's own.
    const free = fit.painted(p); if (longest < CULVERT_M || free.length !== 1 || lengthOf(free[0]!) < lengthOf(p) - 12 || p.filter((q, i) => { const a = p[Math.max(0, i - 1)]!, b = p[Math.min(p.length - 1, i + 1)]!, l = hypot(b[0] - a[0], b[1] - a[1]) || 1; return known(q, (b[0] - a[0]) / l, (b[1] - a[1]) / l); }).length > p.length / 3) continue;
    const l = thin(p), middle = p[p.length >> 1]!, i = Math.floor(middle[0] / LAND_CELL_M), j = Math.floor(middle[1] / LAND_CELL_M), cell = out[`${i},${j}`]; if (!cell) continue;
    ways.forEach(w => carried.add(w)); counts.bridges++; know(l); (cell.bridges ??= [] as unknown as NonNullable<LandCell['bridges']>); (cell.bridges as unknown[]).push([Math.round(width.half * 10), width.gravel, pack(l, i * LAND_CELL_M, j * LAND_CELL_M)]);
  }
  for (const road of roads) {
    const width = paintedRoad(road.tags); if (!width || carried.has(road)) continue;
    const line = road.points.map(([lat, lon]): XZ => { const p = route.frame.toLocal({ lat, lon, height: 0 }); return [p.x, p.z]; }), middle = line[line.length >> 1]!, at = fit.near(middle); if (at === null) continue;
    const height = route.sample(at).height, placed = road.points.map(([lat, lon]) => { const p = route.frame.toLocal({ lat, lon, height }); return fit.place([p.x, p.z]); });
    for (const part of fit.painted(placed)) {
      // What is painted already goes, and long stretches of water: a river needs a bridge of its own.
      const p = dense(part, 4); let now: XZ[] = []; const runs: XZ[][] = [], drowned = p.map(wet); for (let i = 0; i < p.length;) { if (!drowned[i]) { i++; continue; } let j = i; while (j < p.length && drowned[j]) j++; if ((j - i) * 4 < CULVERT_M) drowned.fill(false, i, j); i = j; }
      p.forEach((q, i) => { const a = p[Math.max(0, i - 1)]!, b = p[Math.min(p.length - 1, i + 1)]!, l = hypot(b[0] - a[0], b[1] - a[1]) || 1, skip = drowned[i] || known(q, (b[0] - a[0]) / l, (b[1] - a[1]) / l); if (skip) { if (now.length) { now.push(q, ...p[i + 1] ? [p[i + 1]!] : []); runs.push(now); } now = []; } else { if (!now.length) now.push(...p.slice(Math.max(0, i - 2), i)); now.push(q); } }); if (now.length) runs.push(now);
      for (const run of runs) {
        if (lengthOf(run) < 7) continue; const l = thin(run); counts.added += lengthOf(l); know(l);
        const xs = l.map(q => q[0]), zs = l.map(q => q[1]);
        for (let i = Math.floor((Math.min(...xs) - 24) / LAND_CELL_M); i <= Math.floor((Math.max(...xs) + 24) / LAND_CELL_M); i++) for (let j = Math.floor((Math.min(...zs) - 24) / LAND_CELL_M); j <= Math.floor((Math.max(...zs) + 24) / LAND_CELL_M); j++) {
          const cell = out[`${i},${j}`]; if (!cell) continue; const x = i * LAND_CELL_M, z = j * LAND_CELL_M;
          for (const piece of cut.clipLine(l, x - 24, z - 24, x + LAND_CELL_M + 24, z + LAND_CELL_M + 24)) { const flat = pack(piece, x, z); if (flat.length > 2) (cell.streets as unknown[]).push([width.kind, Math.round(width.half * 10), width.gravel, flat]); }
        }
      }
    }
  }
  // What still stops short of the road it goes on to is led there: two roads of the map meet in a point, two drawn ones have widths and lie where there is room.
  const mappedEnds = mapEnds(route, Object.values(mapped), roads);
  // A second pass can reach a street that was itself short of a junction. For
  // wider gaps require the continuation to be directly ahead on dry ground.
  for (let pass = 0; pass < 2; pass++) for (const end of looseEnds(route, Object.values(out), mappedEnds, q => fit.place(q), 700)) {
    let to = end.to;
    if (!to && pass && end.gap <= 60) {
      const at = (d: number): XZ => [end.x + d * end.tx, end.z + d * end.tz];
      const target = at(end.gap + 2);
      if (!dense([at(0), target], 2).some(wet)) to = target;
    }
    if (!to) continue;
    const l: XZ[] = [[end.x - end.tx * 3, end.z - end.tz * 3], [end.x, end.z], to]; counts.joined++;
    for (let i = Math.floor((Math.min(...l.map(q => q[0])) - 24) / LAND_CELL_M); i <= Math.floor((Math.max(...l.map(q => q[0])) + 24) / LAND_CELL_M); i++) for (let j = Math.floor((Math.min(...l.map(q => q[1])) - 24) / LAND_CELL_M); j <= Math.floor((Math.max(...l.map(q => q[1])) + 24) / LAND_CELL_M); j++) {
      const cell = out[`${i},${j}`]; if (!cell) continue; const flat = pack(l, i * LAND_CELL_M, j * LAND_CELL_M); if (flat.length > 4) (cell.streets as unknown[]).push([end.paint[0], Math.round(end.paint[1] * 10), end.paint[2], flat]);
    }
  }
  // Finish a walking approach at the fitted street, whose kerb can
  // move away from the mapped endpoint. Beyond the street network the
  // mapped trail is the destination. Never send a walk back across Hwy 1.
  const local = Object.values(out).flatMap(c => c.streets.map(([, , , line]) =>
    unpack(line, c.i * LAND_CELL_M, c.j * LAND_CELL_M)));
  for (const group of linkPlans(route)) for (const link of group.links) {
    if (link.spec.kind !== 'path') continue;
    for (const side of [0, -1]) {
      if (side ? link.spec.endsOn : link.spec.startsOn) continue;
      const a = link.rows.at(side)!, b = link.rows.at(side ? -2 : 1)!;
      const tip: XZ = [a.x, a.z], dx = a.x - b.x, dz = a.z - b.z;
      let target: XZ | undefined, least = 35;
      for (const line of local) for (let k = 1; k < line.length; k++) {
        const [x, z] = line[k - 1]!, [u, v] = line[k]!, tx = u - x, tz = v - z;
        const t = Math.max(0, Math.min(1, ((a.x - x) * tx + (a.z - z) * tz) / (tx * tx + tz * tz || 1)));
        const q: XZ = [x + t * tx, z + t * tz], d = hypot(q[0] - a.x, q[1] - a.z);
        if (d >= least || d > 4 && (q[0] - a.x) * dx + (q[1] - a.z) * dz < 0) continue;
        if (dense([tip, q], 2).some(p => {
          const at = route.project(p[0], p[1], a.s, 100);
          return wet(p) || Math.abs(at.lateral) < Math.abs(highwaySide(route, at.chainage, at.lateral < 0 ? -1 : 1).paved) + 1;
        })) continue;
        target = q; least = d;
      }
      if (!target || least < 2) continue;
      const start: XZ = [a.x - dx * .35, a.z - dz * .35];
      for (const cell of Object.values(out)) {
        const x = cell.i * LAND_CELL_M, z = cell.j * LAND_CELL_M;
        if (a.x < x - 60 || a.x > x + LAND_CELL_M + 60 || a.z < z - 60 || a.z > z + LAND_CELL_M + 60) continue;
        const flat = pack([start, tip, target], x, z);
        if (flat.length > 2) (cell.streets as unknown[]).push([STREETS.track, 12, 1, flat]);
      }
    }
  }
  return { cells: out, counts };
}
export const isHighway1 = (t: Readonly<Record<string, string>>) => /^(motorway|trunk|primary)$/.test(t.highway ?? '') && (t.ref ?? '').split(/[;,/]/).some(r => /^(TCH |BC |AB )?1$/.test(r.trim()));
/** How a mapped road is painted, or null for what is not: the highway, paths, tunnels, and roads not built yet. */
/** Mapped bridges of streets, those in several pieces end to end as one line. */
function streetBridges(roads: readonly MappedRoad[], lineOf: (road: MappedRoad) => XZ[] | null): Array<{ ways: MappedRoad[]; line: XZ[]; width: NonNullable<ReturnType<typeof paintedRoad>> }> {
  const left = roads.filter(r => r.tags.bridge && r.tags.bridge !== 'no').map(way => ({ way, line: lineOf(way) })).filter((r): r is { way: MappedRoad; line: XZ[] } => !!r.line && r.line.length > 1), out: ReturnType<typeof streetBridges> = [];
  const same = (a: XZ, b: XZ) => hypot(a[0] - b[0], a[1] - b[1]) < 1;
  while (left.length) {
    const first = left.shift()!, ways = [first.way]; let line = first.line;
    for (let k = 0; k < left.length;) {
      const next = left[k]!.line, back = [...next].reverse(), joined = same(line.at(-1)!, next[0]!) ? [...line, ...next.slice(1)] : same(line.at(-1)!, back[0]!) ? [...line, ...back.slice(1)] : same(line[0]!, next.at(-1)!) ? [...next, ...line.slice(1)] : same(line[0]!, back.at(-1)!) ? [...back, ...line.slice(1)] : null;
      if (!joined) { k++; continue; } line = joined; ways.push(left[k]!.way); left.splice(k, 1); k = 0;
    }
    const widths = ways.map(w => paintedRoad(w.tags)!); out.push({ ways, line, width: widths.reduce((a, b) => b.half < a.half ? b : a) });
  }
  return out;
}
export function paintedRoad(t: Readonly<Record<string, string>>): { kind: number; half: number; gravel: number } | null {
  const h = t.highway ?? '', link = h.endsWith('_link'), cls = h.replace('_link', ''); if (t.tunnel && t.tunnel !== 'no' || t.railway) return null;
  if (isHighway1(t)) return null;
  const kind = link || /^(motorway|trunk|primary|secondary|tertiary)$/.test(cls) ? STREETS.major : /^(residential|unclassified|living_street|road)$/.test(cls) ? STREETS.minor : cls === 'service' ? STREETS.service : cls === 'track' ? STREETS.track : -1; if (kind < 0) return null;
  const lanes = Number.parseFloat(t.lanes ?? ''), width = Number.parseFloat(t.width ?? '');
  const half = width > 0 ? width / 2 : link ? (lanes || 1) * 1.8 + 1.4 : lanes > 2 ? lanes * 1.75 : [5, 3.8, 2.6, 1.7][kind]!;
  return { kind, half: Math.min(14, Math.max(1.3, half)), gravel: kind === STREETS.track || /gravel|dirt|unpaved|ground|compacted|earth|fine_gravel/.test(t.surface ?? '') ? 1 : 0 };
}
