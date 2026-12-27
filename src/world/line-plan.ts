/**
 * Where the power and telephone lines beside the road run, before any tile stands a pole of them: which pole follows on
 * which. It is worked out from the land cells, the streets and the highway's own line alone, never from a tile's ground, so
 * two tiles that a line crosses plan the same line and give its poles the same names (land-wires.ts draws them).
 *
 * The map's lines are cut at the edge of every land cell, 24 m past it. Such a cut is no pylon: the pieces are joined again
 * here. The game's own lines along streets go on from street to street, and a side street's line starts at its neighbour's pole.
 */
import { LAND, STREETS } from './land-classes';
import { LAND_CELL_M, LAND_STEP_M, landHash as hash, type OpenCell } from './land-map';
import type { LandUse } from './land-use';

export type SiteKind = 'wood' | 'tall' | 'pylon';
/** A place for a pole. */
export interface Site {
  readonly id: string;
  /** As planned; the pole may stand a few metres beside it, clear of the pavement. */
  readonly x: number; readonly z: number;
  readonly kind: SiteKind;
  readonly kilovolts: number;
  /** Height of the pole over the ground, metres. */
  readonly high: number;
  /** For a line that follows the highway, how high the wires hang there: a pole beside a bank reaches as high as its neighbours. Above the tile's anchor. */
  readonly topY?: number;
  /** The game's own, not the map's: it stands only where nothing is in its way. */
  readonly ruled: boolean;
  /** The way the line runs here. */
  dx: number; dz: number;
}
/** What an end of a line does: it goes on where no cell was read, is tied to a pole of another line, or is the end. */
export type LineEnd = 'open' | 'end' | { readonly to: Site; readonly line: PlannedLine };
export interface PlannedLine { readonly sites: Site[]; ends: [LineEnd, LineEnd]; /** Its wires come out of the ground at an end, where the newer streets begin. */ readonly buried: boolean }

/** Lines of the map from this many kilovolts up stand on steel towers; under DISTRIBUTION_KV on street poles. */
export const TOWER_KV = 110, DISTRIBUTION_KV = 40;
export const STREET_POLE_STEP_M = 42;
/** Street poles are drawn this far from the verge of the highway. */
const POLE_REACH_M = 430;
/** The cells' lines go this many metres past their edge (scripts/surroundings/build-surroundings.mjs). */
const PAST_EDGE_M = 24;
/** Poles of the map farther apart than this have others between them that nobody has mapped. */
const FILL_FROM_M: Readonly<Record<SiteKind, number>> = { wood: 105, tall: 330, pylon: 1600 }, FILL_STEP_M: Readonly<Record<SiteKind, number>> = { wood: 55, tall: 150, pylon: 420 };
/** Ends of two street lines this near to each other are one line, and an end this near to a pole hangs on it. */
const GO_ON_M = 72, TIE_M = 58, SAME_PLACE_M = 13;

const towerHeight = (kilovolts: number) => kilovolts >= 400 ? 46 : kilovolts >= 200 ? 38 : kilovolts >= TOWER_KV ? 28 : 17;
const kindOf = (kilovolts: number): SiteKind => kilovolts >= TOWER_KV ? 'pylon' : kilovolts >= DISTRIBUTION_KV ? 'tall' : 'wood';
const nameOf = (x: number, z: number) => `${Math.round(x / LAND_STEP_M)},${Math.round(z / LAND_STEP_M)}`;

/** Points every `step` metres along a line of the map, with the way it runs. */
export function* walk(line: { x: Float64Array; z: Float64Array }, step: number, first: number): Generator<{ x: number; z: number; dx: number; dz: number; n: number }> {
  let next = first, run = 0, n = 0;
  for (let k = 1; k < line.x.length; k++) {
    const ax = line.x[k - 1]!, az = line.z[k - 1]!, dx = line.x[k]! - ax, dz = line.z[k]! - az, length = Math.hypot(dx, dz); if (!length) continue;
    for (; next < run + length; next += step) { const t = (next - run) / length; yield { x: ax + dx * t, z: az + dz * t, dx: dx / length, dz: dz / length, n: n++ }; }
    run += length;
  }
}

/** A point of a mapped line, or a cut at a cell's edge. */
interface Knot { id: string; x: number; z: number; kilovolts: number; cut: boolean; next: Set<Knot> }

/** The mapped lines of the cells as one net, whole across the cells' edges. */
function mappedNet(cells: readonly OpenCell[]): Map<string, Knot> {
  const net = new Map<string, Knot>(), cuts: { knot: Knot; from: Knot }[] = [], through: [Knot, Knot][] = [];
  const tie = (a: Knot, b: Knot) => { if (a !== b) { a.next.add(b); b.next.add(a); } };
  for (const cell of cells) for (const [kilovolts, flat] of cell.data.power) {
    let u = 0, v = 0, last: Knot | null = null; const n = flat.length / 2, edge = (m: number) => m === -PAST_EDGE_M / LAND_STEP_M || m === (LAND_CELL_M + PAST_EDGE_M) / LAND_STEP_M;
    for (let k = 0; k < n; k++) {
      u += flat[k * 2]!; v += flat[k * 2 + 1]!; const x = cell.x + u * LAND_STEP_M, z = cell.z + v * LAND_STEP_M, cut = (k === 0 || k === n - 1) && (edge(u) || edge(v));
      let knot: Knot;
      if (cut) knot = { id: '', x, z, kilovolts, cut, next: new Set() };
      else { const id = nameOf(x, z), had = net.get(id); if (had) { had.kilovolts = Math.max(had.kilovolts, kilovolts); knot = had; } else net.set(id, knot = { id, x, z, kilovolts, cut, next: new Set() }); }
      if (last) { if (last.cut && cut) through.push([last, knot]); else if (cut) cuts.push({ knot, from: last }); else if (last.cut) cuts.push({ knot: last, from: knot }); else tie(last, knot); }
      last = knot;
    }
  }
  // From a cut on along the line: into the piece of the next cell that lies on it, as often as it takes.
  for (const { knot, from } of cuts) {
    const n = Math.hypot(knot.x - from.x, knot.z - from.z); if (n < .5) continue; const dx = (knot.x - from.x) / n, dz = (knot.z - from.z) / n;
    const along = (p: Knot) => (p.x - from.x) * dx + (p.z - from.z) * dz, off = (p: Knot) => Math.abs((p.x - from.x) * dz - (p.z - from.z) * dx);
    // The cell beside it may have had this point too, and the whole span with it.
    if ([...from.next].some(k => along(k) > 0 && off(k) < 1.6 + along(k) * .004)) continue;
    let reached = n, to: Knot | null = null;
    for (let turn = 0; turn < 8 && !to; turn++) {
      const other = cuts.find(c => c.from !== from && c.knot !== knot && off(c.knot) < 1.6 && off(c.from) < 1.6 + along(c.from) * .004 && along(c.knot) < reached + 1 && along(c.from) > reached - PAST_EDGE_M * 3);
      if (other) { to = other.from; break; }
      const on: number = Math.max(reached, ...through.filter(ends => ends.every(p => off(p) < 1.6 + along(p) * .004) && Math.min(...ends.map(along)) < reached + 1).map(ends => Math.max(...ends.map(along)))); if (on <= reached) break; reached = on;
    }
    if (to) tie(from, to); else { const open: Knot = { ...knot, id: `open:${nameOf(knot.x, knot.z)}`, next: new Set([from]) }; from.next.add(open); }
  }
  return net;
}

/** Follows the net from knot to knot: a line runs from an end or a branch to the next. */
function mappedLines(net: Map<string, Knot>, sites: Map<string, Site>): PlannedLine[] {
  const out: PlannedLine[] = [], done = new Set<string>(), edge = (a: Knot, b: Knot) => a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
  const site = (k: Knot): Site => { let s = sites.get(k.id); if (!s) { const kind = kindOf(k.kilovolts); sites.set(k.id, s = { id: k.id, x: k.x, z: k.z, kind, kilovolts: k.kilovolts, high: kind === 'wood' ? k.kilovolts ? 11.5 : 8.5 : towerHeight(k.kilovolts), ruled: false, dx: 0, dz: 0 }); } return s; };
  const follow = (start: Knot, second: Knot) => {
    const knots = [start]; let a = start, b = second;
    for (;;) { if (done.has(edge(a, b))) break; done.add(edge(a, b)); knots.push(b); if (b.cut || b.next.size !== 2) break; const on = [...b.next].find(k => k !== a); if (!on) break; a = b; b = on; }
    if (knots.length < 2) return;
    const list: Site[] = [], line: PlannedLine = { sites: list, ends: ['end', 'end'], buried: false };
    knots.forEach((k, i) => {
      if (k.cut) { line.ends[i ? 1 : 0] = 'open'; return; }
      const here = site(k), last = list.at(-1);
      if (last && !knots[i - 1]!.cut) {
        // Between two far ones the map leaves poles out.
        const kind = last.kind === 'pylon' && here.kind === 'pylon' ? 'pylon' : last.kind === 'wood' || here.kind === 'wood' ? 'wood' : 'tall', gap = Math.hypot(here.x - last.x, here.z - last.z), n = gap > FILL_FROM_M[kind] ? Math.round(gap / FILL_STEP_M[kind]) : 1, low = last.high < here.high ? last : here;
        // Named from the end with the smaller name, whichever way the line is followed.
        const [from, to, back] = last.id < here.id ? [last, here, false] as const : [here, last, true] as const, more: Site[] = [];
        for (let m = 1; m < n; m++) { const t = m / n, x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t; more.push({ id: `${from.id}>${to.id}:${m}`, x, z, kind: low.kind, kilovolts: low.kilovolts, high: low.high, ruled: true, dx: 0, dz: 0 }); }
        list.push(...(back ? more.reverse() : more));
      }
      list.push(here);
    });
    if (knots.length > 2 && knots[0] === knots.at(-1)) line.ends = ['open', 'open'];
    // Where three meet the pole belongs to them all.
    ([0, 1] as const).forEach(e => { const k = e ? knots.at(-1)! : knots[0]!; if (!k.cut && k.next.size > 2) line.ends[e] = 'open'; });
    out.push(line);
  };
  const knots = [...net.values()].sort((a, b) => a.id < b.id ? -1 : 1);
  for (const knot of knots) if (knot.next.size !== 2) for (const next of [...knot.next].sort((a, b) => a.id < b.id ? -1 : 1)) follow(knot, next);
  // What is left runs in rings.
  for (const knot of knots) for (const next of knot.next) if (!done.has(edge(knot, next))) follow(knot, next);
  return out;
}

const SERVED: ReadonlySet<number> = new Set([LAND.residential, LAND.commercial, LAND.industrial, LAND.civic, LAND.farmyard, LAND.field, LAND.pasture, LAND.orchard, LAND.vineyard, LAND.greenhouses, LAND.nursery, LAND.parking]);
/** The map leaves most street poles out: one side of every main and minor street with houses, shops or farms beside it has some. */
function streetLines(cells: readonly OpenCell[], use: LandUse, inside: (street: { x0: number; x1: number; z0: number; z1: number }) => boolean, beyondVerge: (x: number, z: number) => number, given: (x: number, z: number) => boolean): PlannedLine[] {
  const out: PlannedLine[] = [];
  for (const cell of cells) cell.streets.forEach((street, s) => {
    const [kind] = cell.data.streets[s]!; if ((kind !== STREETS.major && kind !== STREETS.minor) || !inside(street)) return;
    let list: Site[] = [], buried = false; const end = (into = false) => { if (list.length) out.push({ sites: list, ends: ['end', 'end'], buried: buried || into }); list = []; buried = into; };
    for (const p of walk(street, STREET_POLE_STEP_M, 9)) {
      // Always the side toward the north or, on streets that run north, the west: a street cut into pieces keeps its side.
      const side = Math.abs(p.dx) > .38 ? Math.sign(p.dx) : -Math.sign(p.dz || 1), off = street.half + 2.6, x = p.x - p.dz * side * off, z = p.z + p.dx * side * off;
      // The next cell has the rest of the street.
      if (x < cell.x || x >= cell.x + LAND_CELL_M || z < cell.z || z >= cell.z + LAND_CELL_M) { end(); continue; }
      const away = beyondVerge(x, z), far = street.half + 16;
      if (!(away > 9 && away < POLE_REACH_M && (SERVED.has(use.at(p.x + p.dz * far, p.z - p.dx * far)) || SERVED.has(use.at(p.x - p.dz * far, p.z + p.dx * far))))) { end(); continue; }
      // Newer neighbourhoods have their wires underground.
      if (kind === STREETS.minor && use.at(x - p.dz * side * 12, z + p.dx * side * 12) === LAND.residential && hash(Math.floor(x / 420), Math.floor(z / 420), 137) < .3) { end(true); continue; }
      if (given(x, z)) { end(); continue; }
      list.push({ id: `s${nameOf(x, z)}`, x, z, kind: 'wood', kilovolts: 25, high: kind === STREETS.major ? 12.5 : 11, ruled: true, dx: p.dx, dz: p.dz });
    }
    end();
  });
  return out;
}

/** Lets lines that stop beside each other go on into one another, and ties what still ends beside a pole to that pole. */
function join(lines: PlannedLine[]): void {
  const G = 80, key = (x: number, z: number) => `${Math.floor(x / G)},${Math.floor(z / G)}`, cells = new Map<string, { site: Site; line: PlannedLine }[]>();
  const put = (site: Site, line: PlannedLine) => { const k = key(site.x, site.z), list = cells.get(k); if (list) list.push({ site, line }); else cells.set(k, [{ site, line }]); };
  const around = (x: number, z: number) => { const out: { site: Site; line: PlannedLine }[] = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) out.push(...cells.get(key(x + a * G, z + b * G)) ?? []); return out; };
  const wooden = lines.filter(l => l.sites.length && l.sites.every(s => s.kind === 'wood')); for (const line of wooden) for (const site of line.sites) put(site, line);
  const ends = wooden.flatMap(line => ([0, 1] as const).filter(e => line.ends[e] === 'end').map(e => ({ line, e, site: e ? line.sites.at(-1)! : line.sites[0]! }))).sort((a, b) => a.site.id < b.site.id ? -1 : a.site.id > b.site.id ? 1 : a.e - b.e);
  const distance = (a: Site, b: Site) => Math.hypot(a.x - b.x, a.z - b.z);
  // Each end with the nearest end of another line, where they are each other's nearest.
  const nearest = ends.map((end, i) => { let best = -1, far = GO_ON_M; const near = new Set(around(end.site.x, end.site.z).map(o => o.site)); ends.forEach((o, j) => { if (j === i || o.line === end.line || !near.has(o.site)) return; const d = distance(o.site, end.site); if (d < far) { far = d; best = j; } }); return best; });
  ends.forEach((end, i) => { const j = nearest[i]!; if (j < 0 || nearest[j] !== i || j < i) return; const other = ends[j]!; end.line.ends[end.e] = { to: other.site, line: other.line }; other.line.ends[other.e] = { to: end.site, line: end.line }; });
  for (const end of ends) {
    if (end.line.ends[end.e] !== 'end') continue;
    let best: { site: Site; line: PlannedLine } | null = null, far = TIE_M;
    for (const o of around(end.site.x, end.site.z)) { if (o.line === end.line) continue; const d = distance(o.site, end.site); if (d < far && d > .5) { far = d; best = o; } }
    if (best) end.line.ends[end.e] = { to: best.site, line: best.line };
  }
}

export interface PlanInput {
  readonly cells: readonly OpenCell[]; readonly use: LandUse;
  readonly bounds: { x0: number; z0: number; x1: number; z1: number };
  /** Distance beyond the verge of the nearest road, the same whoever asks. */
  beyondVerge(x: number, z: number): number;
  /** The lines that follow the highway. */
  readonly highway: readonly { readonly x: number; readonly z: number; readonly roadY: number; readonly dx: number; readonly dz: number; readonly first: boolean }[];
}
/** The lines of the map and the game's own, with what each of their ends does. */
export function planLines({ cells, use, bounds, beyondVerge, highway }: PlanInput): PlannedLine[] {
  const sites = new Map<string, Site>(), lines = mappedLines(mappedNet(cells), sites);
  // Beside a line of street poles that the map gives, the game adds none of its own.
  const mapped = new Set<string>(), key = (x: number, z: number) => `${Math.floor(x / 40)},${Math.floor(z / 40)}`;
  for (const { sites: list } of lines) list.forEach((p, k) => { if (p.kind !== 'wood') return; mapped.add(key(p.x, p.z)); const o = list[k - 1]; if (!o || o.kind !== 'wood') return; const m = Math.ceil(Math.hypot(p.x - o.x, p.z - o.z) / 40); for (let i = 0; i <= m; i++) mapped.add(key(o.x + (p.x - o.x) * i / m, o.z + (p.z - o.z) * i / m)); });
  const given = (x: number, z: number) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (mapped.has(key(x + a * 40, z + b * 40))) return true; return false; };
  let list: Site[] = []; const end = () => { if (list.length) lines.push({ sites: list, ends: ['end', 'end'], buried: false }); list = []; };
  for (const p of highway) { if (p.first) end(); if (given(p.x, p.z)) { end(); continue; } list.push({ id: `h${nameOf(p.x, p.z)}`, x: p.x, z: p.z, kind: 'wood', kilovolts: 25, high: 11, topY: p.roadY + 11, ruled: true, dx: p.dx, dz: p.dz }); }
  end();
  // Two lines of the game's own do not stand side by side.
  const own = new Map<string, Site>(); for (const line of lines) for (const s of line.sites) if (s.id.startsWith('h')) own.set(key(s.x, s.z), s);
  const beside = (x: number, z: number) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const s = own.get(key(x + a * 40, z + b * 40)); if (s && Math.hypot(s.x - x, s.z - z) < SAME_PLACE_M) return true; } return false; };
  lines.push(...streetLines(cells, use, street => street.x1 >= bounds.x0 && street.x0 <= bounds.x1 && street.z1 >= bounds.z0 && street.z0 <= bounds.z1, beyondVerge, (x, z) => given(x, z) || beside(x, z)));
  // A street that a cell's edge cuts has a pole on each side of it; two of them side by side are one.
  const ends = new Map<string, Site>();
  for (const line of lines) for (const last of [false, true]) {
    const s = last ? line.sites.at(-1) : line.sites[0]; if (!s?.id.startsWith('s') || line.sites.length < 2) continue;
    let near: Site | undefined; for (const o of ends.values()) if (o !== s && Math.abs(o.x - s.x) < SAME_PLACE_M && Math.hypot(o.x - s.x, o.z - s.z) < SAME_PLACE_M) near = o;
    if (near) { if (last) line.sites.pop(); else line.sites.shift(); } else ends.set(s.id, s);
  }
  join(lines);
  for (const line of lines) line.sites.forEach((s, k, all) => {
    if (s.dx || s.dz) return; const p = all[Math.max(0, k - 1)]!, q = all[Math.min(all.length - 1, k + 1)]!, n = Math.hypot(q.x - p.x, q.z - p.z); if (n) { s.dx = (q.x - p.x) / n; s.dz = (q.z - p.z) / n; } else { s.dz = 1; }
  });
  return lines;
}
