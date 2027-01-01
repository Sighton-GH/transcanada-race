/**
 * What is wrong with the ground a set of tiles draws, measured in two dimensions around the road:
 * places with no surface, open edges a camera could look under, ground over pavement, loose
 * second sheets, spikes and slivers, and large flat facets. Used by the opt-in whole-route audit
 * and, on a few hard places, by the normal suite.
 */
import type { RaceWorld } from '../../src/world/race-world';
import { oppositeAt } from '../../src/world/medians';
import type { DrawnTile } from './ground-tiles';
import { SurfaceSampler } from '../../src/world/surface-sampler';
import { drawnWater } from '../../scripts/audit-surfaces';

export interface GroundAudit {
  tile: string; from: number; to: number; prepareMs: number; terrainTriangles: number;
  probes: number;
  /** Probes with no terrain, road, structure or water anywhere below or above. */
  uncovered: number;
  /** Metres of terrain edge with a drop or nothing beyond it. */
  openEdgeM: number;
  /** Pavement points (about one per square metre) with terrain between the pavement and 4.5 m over it. */
  overPavement: number;
  /** Probes away from pavement where a second terrain sheet hangs .1 to 6 m over another. */
  doubled: number;
  /** Steep (over 80 degrees, half a square metre or more) and needle (longer than 8 m, under 5 cm wide) terrain triangles. */
  steep: number; needles: number;
  /** Square metres in exactly flat terrain facets of over 20000 m2 that no water covers. */
  flatM2: number;
  worst: string[];
}

const CELL = 12, KEY = 1 << 24;
interface Soup { p: Float64Array; count: number; cells: Map<number, number[]> }
const cellKey = (i: number, j: number) => (i + KEY / 2) * KEY + j + KEY / 2;
const soups = new WeakMap<DrawnTile, Map<string, Soup>>();
const FAMILY = (kind: string) => kind === 'terrain' ? 'terrain' : kind === 'road' || kind === 'shoulder' ? 'pavement' : kind === 'structure' || kind === 'barrier' || kind.startsWith('water') ? 'other' : null;

/** World-space triangles of one family of surfaces of a tile, with a grid over them. */
function soup(tile: DrawnTile, family: string): Soup {
  let all = soups.get(tile); if (!all) soups.set(tile, all = new Map());
  let s = all.get(family); if (s) return s;
  const list: number[] = [], cells = new Map<number, number[]>();
  for (const surface of tile.surfaces) {
    if (FAMILY(surface.kind) !== family) continue;
    const { positions: q, indices: n, blocks } = surface;
    // A block of rock stands on the ground and hides it: neither a second sheet nor an open edge.
    for (let t = 0; t + 2 < n.length; t += 3) if (!blocks || n[t]! < blocks[0] || n[t]! >= blocks[1]) for (let k = 0; k < 3; k++) { const v = n[t + k]! * 3; list.push(q[v]! + tile.anchor.x, q[v + 1]! + tile.anchor.y, q[v + 2]! + tile.anchor.z); }
  }
  const p = Float64Array.from(list), count = p.length / 9;
  for (let t = 0; t < count; t++) {
    const o = t * 9, x0 = Math.min(p[o]!, p[o + 3]!, p[o + 6]!), x1 = Math.max(p[o]!, p[o + 3]!, p[o + 6]!), z0 = Math.min(p[o + 2]!, p[o + 5]!, p[o + 8]!), z1 = Math.max(p[o + 2]!, p[o + 5]!, p[o + 8]!);
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const k = cellKey(i, j), l = cells.get(k); if (l) l.push(t); else cells.set(k, [t]); }
  }
  all.set(family, s = { p, count, cells });
  return s;
}
/** All heights of a set of soups at a point. */
function heights(sets: readonly Soup[], x: number, z: number, out: number[]): number[] {
  out.length = 0;
  const key = cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
  for (const s of sets) for (const t of s.cells.get(key) ?? []) {
    const p = s.p, o = t * 9, x1 = p[o]! - x, z1 = p[o + 2]! - z, x2 = p[o + 3]! - x, z2 = p[o + 5]! - z, x3 = p[o + 6]! - x, z3 = p[o + 8]! - z, det = (z2 - z3) * (x1 - x3) + (x3 - x2) * (z1 - z3);
    if (Math.abs(det) < 1e-7) continue;
    const u = ((z2 - z3) * -x3 + (x3 - x2) * -z3) / det, v = ((z3 - z1) * -x3 + (x1 - x3) * -z3) / det, w = 1 - u - v;
    if (u >= -1e-4 && v >= -1e-4 && w >= -1e-4) out.push(u * p[o + 1]! + v * p[o + 4]! + w * p[o + 7]!);
  }
  return out;
}

/** Distance from the route line to the far side of the median. */
const MEDIAN_AUDIT_M = (route: RaceWorld['route'], s: number) => -oppositeAt(route, s, route.sample(s).width).pavedInnerM;
export function auditGround(race: RaceWorld, tiles: readonly DrawnTile[], tile: DrawnTile, options: { reachM?: number } = {}): GroundAudit {
  const { route } = race, [from, to] = tile.interval, reach = options.reachM ?? 640;
  const near = tiles.filter(t => t.interval[1] >= from - 5200 && t.interval[0] <= to + 5200);
  const sets = (family: string) => near.map(t => soup(t, family));
  const terrain = sets('terrain'), pavement = sets('pavement'), other = sets('other'), all = [...terrain, ...pavement, ...other], own = soup(tile, 'terrain'), h: number[] = [], g: number[] = [];
  const result: GroundAudit = { tile: tile.id, from, to, prepareMs: tile.prepareMs, terrainTriangles: own.count, probes: 0, uncovered: 0, openEdgeM: 0, overPavement: 0, doubled: 0, steep: 0, needles: 0, flatM2: 0, worst: [] };
  const seen: Record<string, number> = {};
  const note = (what: string, x: number, z: number, detail: number) => { if ((seen[what] = (seen[what] ?? 0) + 1) > 3) return; const p = route.project(x, z, (from + to) / 2, (to - from) / 2 + 600); result.worst.push(`${what} ${p.chainage.toFixed(0)}:${p.lateral.toFixed(1)} ${detail.toFixed(2)}`); };

  // Probes across the road: 2 m apart within 50 m of it, wider beyond.
  // An end whose neighbour was not streamed is a loose edge of the sample, not of the ground.
  const lo = from < 1 || tiles.some(t => Math.abs(t.interval[1] - from) < 1) ? from : from + 400, hi = to > route.length - 1 || tiles.some(t => Math.abs(t.interval[0] - to) < 1) ? to : to - 400;
  const last = Math.min(route.length - 1, hi);
  for (let s = lo + .7; s < last; s += 3) {
    const p = route.sample(s), rx = Math.cos(p.heading), rz = -Math.sin(p.heading), wide = Math.round((s - from) / 3) % 5 === 0;
    for (let d = -reach + .3; d < reach; d += Math.abs(d) < 50 ? 2 : 12) {
      if (Math.abs(d) > 130 && !wide) continue;
      const x = p.x + rx * d, z = p.z + rz * d;
      // Far out on the inside of a bend a place belongs to another stretch of road, whose tile may not be here.
      if (Math.abs(d) > 160) { const at = route.project(x, z, s, 4000).chainage; if (at < lo || at > last) continue; }
      result.probes++;
      // Keep the terrain hits for the layer check. Other surfaces matter
      // for coverage only when this point has no terrain.
      const layers = heights(terrain, x, z, h);
      if (!layers.length && !heights(pavement, x, z, g).length && !heights(other, x, z, g).length) { result.uncovered++; note('uncovered', x, z, 0); continue; }
      // The grass median is a finished strip over the formation, closed at both edges by pavement.
      if (d < 0 && d > -45 && route.hasOppositeCarriageway(s) && d > -MEDIAN_AUDIT_M(route, s)) continue;
      if (layers.length > 1) layers.sort((a, b) => b - a);
      if (layers.length > 1 && layers.some((y, k) => k > 0 && layers[k - 1]! - y > .1 && layers[k - 1]! - y < 6)
        && [[0, 0], [3.4, 0], [-3.4, 0], [0, 3.4], [0, -3.4]].every(([a, b]) => !heights(pavement, x + a!, z + b!, g).length && !heights(other, x + a!, z + b!, g).length)) { result.doubled++; note('doubled', x, z, layers[0]! - layers[1]!); }
    }
  }
  // Pavement: every triangle of the tile sampled about every metre.
  const paved = soup(tile, 'pavement'), joins = route.sections.map(section => route.sample(section.startM));
  for (let t = 0; t < paved.count; t++) {
    const o = t * 9, p = paved.p, ax = p[o]!, ay = p[o + 1]!, az = p[o + 2]!, bx = p[o + 3]! - ax, by = p[o + 4]! - ay, bz = p[o + 5]! - az, cx = p[o + 6]! - ax, cy = p[o + 7]! - ay, cz = p[o + 8]! - az;
    const n = Math.max(1, Math.ceil(Math.max(Math.hypot(bx, bz), Math.hypot(cx, cz), Math.hypot(bx - cx, bz - cz)) / 1.2));
    for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
      const u = (i + 1 / 3) / n, v = (j + 1 / 3) / n, x = ax + bx * u + cx * v, z = az + bz * u + cz * v, y = ay + by * u + cy * v;
      let top = -Infinity;
      for (const q of heights(terrain, x, z, h)) if (q > y + .004 && q < y + 4.5 && q > top) top = q;
      if (top === -Infinity) continue;
      // The verge starts exactly at the edge: only pavement seen from above counts.
      // The strip that closes the seam between two sections reaches a metre under the gravel at both edges (race-section-tiles.ts joinApron).
      if (joins.some(j => Math.hypot(j.x - x, j.z - z) < 14 && Math.abs((x - j.x) * Math.cos(j.heading) - (z - j.z) * Math.sin(j.heading)) > j.width / 2)) continue;
      if (!heights(pavement, x, z, g).some(q => q >= top - .004)) { result.overPavement++; note('over-pavement', x, z, top - y); }
    }
  }
  // Edges and shapes of the tile's own terrain.
  const p = own.p, q = (v: number) => Math.round(v * 200), ids = new Map<string, number>(), corner = new Int32Array(own.count * 3);
  for (let v = 0; v < corner.length; v++) { const k = `${q(p[v * 3]!)},${q(p[v * 3 + 1]!)},${q(p[v * 3 + 2]!)}`; let id = ids.get(k); if (id === undefined) ids.set(k, id = ids.size); corner[v] = id; }
  const edges = new Map<number, number[]>(), normal = new Float64Array(own.count * 3), area = new Float64Array(own.count), M = 1 << 26;
  for (let t = 0; t < own.count; t++) {
    const o = t * 9, ux = p[o + 3]! - p[o]!, uy = p[o + 4]! - p[o + 1]!, uz = p[o + 5]! - p[o + 2]!, vx = p[o + 6]! - p[o]!, vy = p[o + 7]! - p[o + 1]!, vz = p[o + 8]! - p[o + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1; area[t] = l / 2; normal.set([nx / l, ny / l, nz / l], t * 3);
    const longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)), cx = (p[o]! + p[o + 3]! + p[o + 6]!) / 3, cz = (p[o + 2]! + p[o + 5]! + p[o + 8]!) / 3;
    if (Math.abs(ny / l) < .17 && l / 2 > .5) { result.steep++; note('steep', cx, cz, l / 2); }
    if (longest > 8 && l / longest < .05) { result.needles++; note('needle', cx, cz, longest); }
    for (let k = 0; k < 3; k++) { const a = corner[t * 3 + k]!, b = corner[t * 3 + (k + 1) % 3]!; if (a === b) continue; const e = a < b ? a * M + b : b * M + a, list = edges.get(e); if (list) list.push(t * 3 + k); else edges.set(e, [t * 3 + k]); }
  }
  for (const uses of edges.values()) {
    if (uses.length !== 1) continue;
    const c = uses[0]!, t = Math.floor(c / 3), k = c % 3, o = t * 9, a = o + k * 3, b = o + (k + 1) % 3 * 3, m = o + (k + 2) % 3 * 3;
    const dx = p[b]! - p[a]!, dz = p[b + 2]! - p[a + 2]!, l = Math.hypot(dx, dz); if (l < .3) continue;
    let nx = dz / l, nz = -dx / l; if ((p[m]! - p[a]!) * nx + (p[m + 2]! - p[a + 2]!) * nz > 0) { nx = -nx; nz = -nz; }
    const parts = Math.max(1, Math.round(l / 6));
    for (let i = 0; i < parts; i++) {
      const u = (i + .5) / parts, x = p[a]! + dx * u, z = p[a + 2]! + dz * u, y = p[a + 1]! + (p[b + 1]! - p[a + 1]!) * u;
      const at = route.project(x, z, (from + to) / 2, (to - from) / 2 + 800);
      // The outer rim lies under the far land; ends of the whole route are not joins.
      if (lo > from && at.chainage < lo || hi < to && at.chainage > hi) continue;
      if (at.distance > reach || at.chainage < 5 || at.chainage > route.length - 5) continue;
      if (heights(all, x + nx * .02, z + nz * .02, h).some(v => v > y - .15)) continue;
      // Under a road or a deck, or inside a tunnel's box, nobody can look at it.
      if (heights(pavement, x, z, g).some(v => v > y - .02) || heights(other, x + nx * .02, z + nz * .02, g).length) continue;
      const below = Math.max(y - 99, ...h.filter(v => v < y));
      result.openEdgeM += l / parts; note('open-edge', x, z, y - below);
    }
  }
  // Flat facets: neighbouring triangles in one plane.
  const group = new Int32Array(own.count).fill(-1);
  // Inland water is part of the terrain renderer's mesh, not a separately
  // installed surface. Only its actually drawn portion may hide a flat bed.
  // Keep the other ground checks unchanged: water is not a terrain repair.
  const water = near.flatMap(t => t.ground?.inland ? [{ anchor: t.anchor, sampler: new SurfaceSampler([drawnWater(t.ground.inland)], 24) }] : []);
  const wet = (x: number, y: number, z: number) => water.some(({anchor, sampler}) =>
    sampler.sampleHeight(x - anchor.x, z - anchor.z, y - anchor.y - .02) !== undefined);
  // Equal-area subtriangle centres, so a big dry area beside a lake is not
  // dismissed on the strength of one wet centroid. Only used on large facets.
  const exposedArea = (t: number) => {
    if (!water.length) return area[t]!;
    const o = t * 9, ax = p[o]!, ay = p[o + 1]!, az = p[o + 2]!,
      bx = p[o + 3]! - ax, by = p[o + 4]! - ay, bz = p[o + 5]! - az,
      cx = p[o + 6]! - ax, cy = p[o + 7]! - ay, cz = p[o + 8]! - az;
    const n = Math.max(1, Math.ceil(Math.max(Math.hypot(bx, bz), Math.hypot(cx, cz), Math.hypot(bx - cx, bz - cz)) / 12));
    let dry = 0;
    const probe = (u: number, v: number) => { if (!wet(ax + bx * u + cx * v, ay + by * u + cy * v, az + bz * u + cz * v)) dry++; };
    for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
      probe((i + 1 / 3) / n, (j + 1 / 3) / n);
      if (i + j < n - 1) probe((i + 2 / 3) / n, (j + 2 / 3) / n);
    }
    return area[t]! * dry / (n * n);
  };
  const neighbours = new Map<number, number[]>();
  for (const uses of edges.values()) if (uses.length === 2) { const [a, b] = uses.map(c => Math.floor(c / 3)) as [number, number]; for (const [s, d] of [[a, b], [b, a]] as const) { const l = neighbours.get(s); if (l) l.push(d); else neighbours.set(s, [d]); } }
  for (let t = 0; t < own.count; t++) {
    if (group[t]! >= 0) continue;
    const stack = [t], members: number[] = []; group[t] = t; let sum = 0;
    while (stack.length) { const c = stack.pop()!; members.push(c); sum += area[c]!; for (const d of neighbours.get(c) ?? []) if (group[d]! < 0 && normal[t * 3]! * normal[d * 3]! + normal[t * 3 + 1]! * normal[d * 3 + 1]! + normal[t * 3 + 2]! * normal[d * 3 + 2]! > .9999995) { group[d] = t; stack.push(d); } }
    if (sum > 20000) { const x = (p[t * 9]! + p[t * 9 + 3]! + p[t * 9 + 6]!) / 3, z = (p[t * 9 + 2]! + p[t * 9 + 5]! + p[t * 9 + 8]!) / 3; if (!heights(other, x, z, h).some(v => v > p[t * 9 + 1]! - 3) && route.project(x, z, (from + to) / 2, (to - from) / 2 + 800).distance < reach) { const exposed = members.reduce((total, face) => total + exposedArea(face), 0); if (exposed > 20000) { result.flatM2 += exposed; note('flat', x, z, exposed); } } }
  }
  return result;
}
