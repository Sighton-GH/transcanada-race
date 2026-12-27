/**
 * Roads that stop where the map goes on: every end of a street painted on the ground and of a built side road near the
 * highway that lies on no other road, on the highway's pavement or at an end the map has too. Read by
 * tests/surroundings.test.ts and `node scripts/surroundings/fit-land.mjs ends` (docs/SURROUNDINGS.md).
 */
import { frameAt } from '../../src/world/interchanges';
import { highwaySide, linkPlans, type LinkPlan } from '../../src/world/road-links';
import type { LandCell } from '../../src/world/land-map';
import { LAND_CELL_M } from '../../src/world/land-map';
import { STREETS } from '../../src/world/land-classes';
import type { WorldRoute } from '../../src/world/route';
import { Stations, isHighway1, paintedRoad, unpack, type MappedRoad } from './land-fit';

type XZ = readonly [number, number];
export interface LooseEnd { /** Chainage in the section, metres. */ s: number; /** Metres from the middle of the highway, negative on the left. */ lateral: number; x: number; z: number; what: 'street' | 'road' | 'ramp'; id: string; /** Metres to the nearest other road ahead of it, Infinity beyond 60. */ gap: number;
  /** The way it runs, how it is painted on the ground ([kind, half width, gravel]), and the place on the nearest road it would go on to, if there is one close by. */ tx: number; tz: number; paint: readonly [number, number, number]; to?: XZ }

/** A road this near ahead is the one it goes on to. */
const JOIN_M = 26;
/** Lines of roads by square, to ask what lies at a place. */
class Net {
  private readonly cells = new Map<string, Array<{ a: XZ; b: XZ; half: number; owner: unknown }>>();
  add(line: readonly XZ[], half: number, owner: unknown): void {
    for (let i = 1; i < line.length; i++) { const a = line[i - 1]!, b = line[i]!, seg = { a, b, half, owner }; for (let x = Math.floor((Math.min(a[0], b[0]) - half - 4) / 40); x <= Math.floor((Math.max(a[0], b[0]) + half + 4) / 40); x++) for (let z = Math.floor((Math.min(a[1], b[1]) - half - 4) / 40); z <= Math.floor((Math.max(a[1], b[1]) + half + 4) / 40); z++) { const k = `${x},${z}`, list = this.cells.get(k); if (list) list.push(seg); else this.cells.set(k, [seg]); } }
  }
  /** Whether another road than `owner` covers the place, give or take `room` (at most 4 m). */
  covers([x, z]: XZ, owner: unknown, room: number): boolean {
    return (this.cells.get(`${Math.floor(x / 40)},${Math.floor(z / 40)}`) ?? []).some(({ a, b, half, owner: other }) => { if (other === owner) return false; const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < half + room; });
  }
}
const streetsOf = (cells: Iterable<LandCell>) => [...cells].flatMap(cell => cell.streets.map(([kind, half, gravel, flat]) => ({ paint: [kind, Math.max(1.3, half / 10), gravel] as const, half: Math.max(1.3, half / 10), line: unpack(flat, cell.i * LAND_CELL_M, cell.j * LAND_CELL_M) }))).filter(s => s.line.length > 1);
const OPEN = (l: LinkPlan) => [!l.spec.startsOn && !l.leaves && l.spec.meets !== 'start', !l.spec.endsOn && !l.joins && l.spec.meets !== 'end'] as const;

/** Ends of the map's own roads (as mapped, before they are moved beside the drawn highway). */
export function mapEnds(route: WorldRoute, mapped: Iterable<LandCell>, roads: readonly MappedRoad[]): XZ[] {
  const stations = new Stations(route), net = new Net(), lines: Array<{ line: XZ[]; half: number; owner: unknown }> = streetsOf(mapped).map(s => ({ ...s, owner: s }));
  for (const road of roads) {
    if (!isHighway1(road.tags) && !paintedRoad(road.tags)) continue;
    const first = route.frame.toLocal({ lat: road.points[0]![0], lon: road.points[0]![1], height: 0 }), at = stations.near(first.x, first.z, 3000); if (!at) continue;
    const height = route.sample(at.s).height, line = road.points.map(([lat, lon]): XZ => { const p = route.frame.toLocal({ lat, lon, height }); return [p.x, p.z]; });
    lines.push({ line, half: 1.5, owner: road });
  }
  for (const l of lines) net.add(l.line, 1.5, l.owner);
  // The same road is in both lists: an end counts only when nothing goes on from it in any direction but back.
  return lines.flatMap(({ line }) => [[line[0]!, line[1]!], [line.at(-1)!, line.at(-2)!]] as const).filter(([e, inner]) => {
    const l = Math.hypot(e[0] - inner[0], e[1] - inner[1]) || 1, tx = (e[0] - inner[0]) / l, tz = (e[1] - inner[1]) / l;
    for (let k = -4; k <= 4; k++) { const c = Math.cos(k * .5), s = Math.sin(k * .5); if (net.covers([e[0] + (tx * c - tz * s) * 7, e[1] + (tz * c + tx * s) * 7], null, 1)) return false; }
    return true;
  }).map(([e]) => e);
}

/** Every loose end within `reach` of the middle of the highway. `place` moves a mapped place beside the drawn highway. */
export function looseEnds(route: WorldRoute, drawn: Iterable<LandCell>, ends: readonly XZ[], place: (at: XZ) => XZ, reach = 380): LooseEnd[] {
  const stations = new Stations(route), net = new Net(), walks = new Net(), out: LooseEnd[] = [], tips: Array<{ e: XZ; inner: XZ; half: number; owner: unknown; what: LooseEnd['what']; id: string; paint: LooseEnd['paint'] }> = [];
  const cells = [...drawn];
  for (const s of streetsOf(cells)) { net.add(s.line, s.half, s); for (const [e, inner] of [[s.line[0]!, s.line[1]!], [s.line.at(-1)!, s.line.at(-2)!]] as const) tips.push({ e, inner, half: s.half, owner: s, what: 'street', id: '', paint: s.paint }); }
  // A street goes on over its bridge.
  for (const cell of cells) for (const [half, gravel, flat] of cell.bridges ?? []) { const line = unpack(flat, cell.i * LAND_CELL_M, cell.j * LAND_CELL_M), own = { line }; net.add(line, half / 10, own); for (const [e, inner] of [[line[0]!, line[1]!], [line.at(-1)!, line.at(-2)!]] as const) tips.push({ e, inner, half: half / 10, owner: own, what: 'street', id: '', paint: [STREETS.minor, half / 10, gravel] }); }
  for (const plan of linkPlans(route)) for (const l of plan.links) {
    if (l.spec.kind === 'path') walks.add(l.rows.map(r => [r.x, r.z]), 1, l);
    if (l.spec.kind !== 'road' && l.spec.kind !== 'ramp') continue;
    const mid = l.rows.map((r): XZ => [r.x + r.nx * (r.left + r.right) / 2, r.z + r.nz * (r.left + r.right) / 2]), half = Math.max(...l.rows.map(r => r.right - r.left)) / 2; net.add(mid, Math.min(half, 9), l);
    OPEN(l).forEach((open, k) => { if (open) tips.push({ e: k ? mid.at(-1)! : mid[0]!, inner: k ? mid.at(-3)! : mid[2]!, half: 4, owner: l, what: l.spec.kind as 'road' | 'ramp', id: l.spec.id, paint: [l.spec.plain ? STREETS.minor : STREETS.major, Math.max(1.5, l.spec.goesOn?.[k] ?? 2.6), 0] }); });
  }
  const known = new Map<string, XZ[]>(), cell = (v: number) => Math.floor(v / 20); for (const e of ends) for (const p of [e, place(e)]) { const k = `${cell(p[0])},${cell(p[1])}`; known.set(k, [...known.get(k) ?? [], p]); }
  const mapped = ([x, z]: XZ) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of known.get(`${cell(x) + i},${cell(z) + j}`) ?? []) if (Math.hypot(p[0] - x, p[1] - z) < 16) return true; return false; };
  // A turning loop ends on its own street.
  const backOnItself = (t: typeof tips[number]) => { const line = (t.owner as { line?: XZ[] }).line; if (!line) return false; const order = t.e === line[0] ? line : [...line].reverse(); let u = 0; return order.some((q, i) => { if (!i) return false; const p = order[i - 1]!, dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz), v = Math.max(0, Math.min(1, ((t.e[0] - p[0]) * dx + (t.e[1] - p[1]) * dz) / (l * l || 1))), far = Math.hypot(t.e[0] - p[0] - dx * v, t.e[1] - p[1] - dz * v); u += l; return u - l + v * l > 20 && far < t.half + .5; }); };
  for (const t of tips) {
    // A walking track may also terminate on a built footbridge approach.
    if (t.paint[0] === STREETS.track && walks.covers(t.e, t.owner, .5)) continue;
    const at = stations.near(t.e[0], t.e[1], reach + 40); if (!at || at.s <= 60 || at.s >= route.length - 60) continue;
    const p = route.project(t.e[0], t.e[1], at.s, 90), right = highwaySide(route, p.chainage, 1), left = highwaySide(route, p.chainage, -1); if (Math.abs(p.lateral) > reach || p.chainage < 60 || p.chainage > route.length - 60) continue;
    const onHighway = ([x, z]: XZ, room: number) => { const f = frameAt(route, p.chainage), d = (x - f.x) * f.nx + (z - f.z) * f.nz; return d < right.paved + room && d > left.paved - room; };
    if (onHighway(t.e, 1.5) || net.covers(t.e, t.owner, .5) || mapped(t.e) || backOnItself(t)) continue;
    const l = Math.hypot(t.e[0] - t.inner[0], t.e[1] - t.inner[1]) || 1; let gap = Infinity;
    for (let d = 1; d <= 60 && gap === Infinity; d++) { const q: XZ = [t.e[0] + (t.e[0] - t.inner[0]) / l * d, t.e[1] + (t.e[1] - t.inner[1]) / l * d]; if (onHighway(q, 0) || net.covers(q, t.owner, 0)) gap = d; }
    const tx = (t.e[0] - t.inner[0]) / l, tz = (t.e[1] - t.inner[1]) / l; let to: XZ | undefined;
    for (let d = 1; d <= JOIN_M && !to; d++) for (const turn of [0, .3, -.3, .6, -.6, .9, -.9, 1.25, -1.25]) {
      if (d * (1 + Math.abs(turn)) > JOIN_M) continue; const c = Math.cos(turn), n = Math.sin(turn), at = (m: number): XZ => [t.e[0] + (tx * c - tz * n) * m, t.e[1] + (tz * c + tx * n) * m];
      if (onHighway(at(d), 0) || net.covers(at(d), t.owner, 0)) { to = at(d + 2); break; }
    }
    // Two pieces of one street end at the same place in both cells.
    if (out.some(o => Math.hypot(o.x - t.e[0], o.z - t.e[1]) < 2)) continue;
    out.push({ s: p.chainage, lateral: p.lateral, x: t.e[0], z: t.e[1], what: t.what, id: t.id, gap, tx, tz, paint: t.paint, ...(to ? { to } : {}) });
  }
  return out.sort((a, b) => a.s - b.s);
}
