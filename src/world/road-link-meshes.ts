import {burnabyArches,burnabyRails,isBurnabyLakeOverpass} from './burnaby-overpass';
import {supportFor,needsBarrier} from './link-support';
import type {BankRail} from './bank-rails';
import {laneTexture} from './lane-paving';
import {trials} from "../trials/pack-3";
/**
 * Surfaces of the real ramps, crossroads and overpasses (road-links.ts) that fall in one
 * streamed tile: pavement, verges, bridge concrete and paint. A stretch between two rows belongs
 * to the tile that holds its chainage. The ground itself is shaped by corridor-ground.ts.
 */
import { crossSection, MEDIAN_VERGE_M } from './carriageway';
import { oppositeAt } from './medians';
import { WATER_BED_M, VERGE_FOOT_M, vergeEnd, vergeProfile, VERGE_M, WALL_VERGE_M } from './corridor-grading';
import type { EdgePair } from './ground-bodies';
import { MeshBuilder, frameAt, type InterchangePaint, type InterchangeTile, type InterchangeTileInput } from './interchanges';
import { barrierBeyond, finishLine } from './road-beyond';
import { ferryPaint } from './ferry-terminal';
import { highwaySide, linkPavementAt, lowerRoadBeside, WALL_DROP_M, LINK_CLEARANCE_M, LINK_DECK_M, LINK_LANE_M, linkPlans, linkPoint, tunnelTopAt, type GroupPlan, type LinkPlan, type LinkRow, type P3 } from './road-links';
import type { WorldRoute } from './route';
import { SurfaceSampler } from './surface-sampler';
import { flatM } from './flat';
import {cableSupportedSpanAt} from './highway-structures';
import {mappedLinkBarrierParts} from './port-collector-barrier';

const PAINT_LIFT_M = .02, EDGE_HALF_M = .06, PARAPET_M = .85, PARAPET_WIDTH_M = .45;
/** Lane lines: 3 m of paint every 12 m; the dotted line beside an exit or entry lane: 3 m every 6 m. */
const DASH_M = 3, DASH_PERIOD_M = 12, DOTTED_PERIOD_M = 6;
/** Banks beside a high ramp: metres out for each metre down, the gentle one first, and how far one may reach. */
const BANKS = [2, 1.5, 1.15] as const, BANK_REACH_M = 16;
/**
 * The walls that hold the earth behind an abutment run back this far, and the embankment ends this much short of their
 * start. From there its earth falls away toward the span and round the walls in a cone, as real ones do; the walls and
 * the pavement hide that it is low under the road. It used to keep the road's height right up to the abutment, and
 * since the ground's grid is 4 m wide it stood out through the walls in pointed heaps (km 943.87).
 */
const RETURN_M = 12, RETURN_BURIED_M = 2;
const PIER_SPACING_M = 30;
/** Two places of one road this far apart along it are as two roads. */
const LOOP_M = 60;

/**
 * Where the picture of the asphalt lies across a road: it counts from the left lane line, so that worn wheel tracks,
 * patches and joints keep to the lanes and run on from the lane beside the highway into the ramp. Offsets themselves
 * don't: they count from the highway's edge line there and from the ramp's middle past the nose. The first lane of the
 * picture begins LANE_AT_M in (ROAD_LOOK in src/render/look/surface-look.ts).
 */
const LANE_AT_M = 1.82;
export const grainAt = (row: LinkRow, o: number): number => (o - row.laneLeft + LANE_AT_M) / 3;
// The scan repeats every three metres. Pin its phase to the highway at
// the gore and count along the ramp from there. In the opposite direction
// increasing link distance follows decreasing highway chainage.
export function grainAlong(link: LinkPlan): (row: LinkRow) => number {
  const end = link.leaves ?? link.joins;
  if (!end) return row => row.u / 3;
  const sign = end.carriageway === 'with' ? 1 : -1;
  const anchor = link.rows.reduce((a, b) => Math.abs(b.s - end.goreM) < Math.abs(a.s - end.goreM) ? b : a);
  const phase = anchor.s % 3;
  return row => (phase + sign * (row.u - anchor.u)) / 3;
}
const pair = (row: LinkRow, lift = 0): EdgePair => { const a = linkPoint(row, row.left, lift), b = linkPoint(row, row.right, lift); return { lx: a[0], ly: a[1], lz: a[2], rx: b[0], ry: b[1], rz: b[2] }; };

/** Distance along a link from each row to the nearest one on a bridge. */
function fromBridge(rows: readonly LinkRow[]): Float64Array {
  const out = new Float64Array(rows.length).fill(Infinity); let last = -Infinity;
  for (let i = 0; i < rows.length; i++) { if (rows[i]!.bridge) last = rows[i]!.u; out[i] = rows[i]!.u - last; }
  last = Infinity; for (let i = rows.length - 1; i >= 0; i--) { if (rows[i]!.bridge) last = rows[i]!.u; out[i] = Math.min(out[i]!, last - rows[i]!.u); }
  return out;
}
/** What the links ask of the ground: chains of cross-sections that rest on it (`held`: on walls, so that the ground only keeps below them), and bridge decks it stays clear of. */
export interface GroundChain { rows: EdgePair[]; deck: boolean; held: boolean; drop: number }
export function linkGroundChains(plan: GroupPlan): GroundChain[] {
  const out: GroundChain[] = [];
  for (const link of plan.links) {
    let open: GroundChain | null = null; const bridge = fromBridge(link.rows);
    link.rows.forEach((row, i) => {
      const held = trials.ends==="now" && !row.bridge && bridge[i]! < RETURN_M - RETURN_BURIED_M;
      if (i > 0 && open && (row.bridge !== open.deck || held !== open.held)) {
        // The row between the two belongs to both; an embankment ends at its own last row.
        if(trials.ends!=="now"&&row.bridge&&!open.deck)open.rows.push(pair(row));
        if (open.held || (open.deck && trials.ends==="now")) open.rows.push(pair(row)); const last = open.rows.at(-1), from: GroundChain = open; open = null;
        if(trials.ends!=="now"&&from.deck&&!row.bridge&&last)out.push(open={rows:[last],deck:false,held:false,drop:0});
        if (held && !from.deck && last) out.push(open = { rows: [last], deck: false, held, drop: 0 });
      }
      if (!open) out.push(open = { rows: [], deck: row.bridge, held, drop: row.bridge ? LINK_DECK_M[link.spec.kind] + .6 : 0 });
      if (row.right - row.left > .3) open.rows.push(pair(row));
    });
  }
  return out.filter(c => c.rows.length > 1);
}

/** At most so many rows of rail on the banks of one road piece. */
const MOST_RAILS=30;
export function buildLinkTile(input: InterchangeTileInput): InterchangeTile {
  const { route, anchor } = input, [start, end] = input.interval;
  const plans = linkPlans(route, start, end);
  const road = new MeshBuilder(anchor), skirts = new MeshBuilder(anchor), structure = new MeshBuilder(anchor), weatheringSteel=new MeshBuilder(anchor),pedestrianRail=new MeshBuilder(anchor), paint: InterchangePaint[] = [];
  const rails:BankRail[]=[];
  const stats = { ramps: 0, crossroads: 0, rampRows: 0 };
  const settled = input.terrain?.positions instanceof Float32Array && input.groundCoordinates ? settle(route, input.interval, anchor, input.terrain.positions, input.terrain.indices, input.groundCoordinates) : null;
  const ground = input.terrain && input.terrain.positions.length >= 9 ? new SurfaceSampler([input.terrain], 32) : null;
  const sample = (x: number, z: number) => ground?.sampleHeight(x - anchor.x, z - anchor.z);
  const groundAt = (x: number, z: number) => { const h = sample(x, z) ?? sample(x + 2, z) ?? sample(x - 2, z) ?? sample(x, z + 2) ?? sample(x, z - 2); return h === undefined ? undefined : h + anchor.y; };
  for (const plan of plans) for (const link of plan.links) {
    const rows = link.rows, mine = (i: number) => { const s = (rows[i - 1]!.s + rows[i]!.s) / 2; return s >= start && s < end; };
    if (!rows.some((_, i) => i > 0 && mine(i))) continue;
    if (link.spec.kind === 'ramp') stats.ramps++; else stats.crossroads++;
    pavement(route, link, mine, road, skirts, structure, groundAt,rails);
    if(trials.roads!=="now"&&link.spec.kind==="path")guardPath(route,link,mine,structure);
    bridge(route, plan, link, mine, structure, groundAt);
    burnabyArches(link,input.interval,weatheringSteel);
    burnabyRails(link,input.interval,pedestrianRail);
    paintLink(route,link, mine, anchor, paint);
    stats.rampRows += rows.length;
  }
  highwayWalls(route, input.interval, structure);
  if (end >= route.length - 1) barrierBeyond(route, structure);
  paint.push(...finishLine(route, input.interval, anchor, PAINT_LIFT_M), ...ferryPaint(route, input.interval, anchor, PAINT_LIFT_M));
  return { road: road.surface(), skirts: settled ? clearOf(route, settled, skirts.surface(), anchor, (start + end) / 2) : skirts.surface(), structure: structure.surface(), ...(weatheringSteel.indices.length&&{weatheringSteel:weatheringSteel.surface()}),...(pedestrianRail.indices.length&&{pedestrianRail:pedestrianRail.surface()}), paint, stats, rails };
}

/** Pavement of the ramps and crossroads near a tile, and the highway's beside them: points about every metre with their height. */
interface PavingCells { first: Map<number, number>; next: Int32Array }
interface Paved { low?: Map<number, number>; cells?: PavingCells; x: Float32Array; y: Float32Array; z: Float32Array; count: number }
/** Those points are half a million at a large interchange, so every tile writes them into the same arrays: a pavement is only read until the next tile's. */
const paving: Paved = { x: new Float32Array(1 << 16), y: new Float32Array(1 << 16), z: new Float32Array(1 << 16), count: 0 };
function pave(x: number, y: number, z: number): void {
  const at = paving.count++; if (at === paving.x.length) for (const axis of ['x', 'y', 'z'] as const) { const longer = new Float32Array(at * 2); longer.set(paving[axis]); paving[axis] = longer; }
  paving.x[at] = x; paving.y[at] = y; paving.z[at] = z;
}
const CELL_M = 4;
const pavingKey = (x: number, z: number) => (Math.floor(x / CELL_M) + 65536) * 131072 + Math.floor(z / CELL_M) + 65536;
/** The points by square of `CELL_M`: the first in each square, and after each point the next one there (-1: none). */
function byCell(paved: Paved): PavingCells {
  // The terrain and the skirts are checked twice each against the same
  // immutable pavement samples. Keep their index until the tile is done.
  if (paved.cells) return paved.cells;
  const first = new Map<number, number>(), next = new Int32Array(paved.count);
  for (let i = 0; i < paved.count; i++) { const k = pavingKey(paved.x[i]!, paved.z[i]!); next[i] = first.get(k) ?? -1; first.set(k, i); }
  return paved.cells = { first, next };
}
/** Where the two directions draw together or apart, the verge between two rows cuts this far inside its line. */
const VERGE_ROOM_M = .4;
/** Inside verge of our direction and of the other: between them lies the median's grass. `middle` where there is no median. */
function insideEdges(route: WorldRoute, s: number, width: number, middle: number): readonly [number, number] {
  if (!route.hasOppositeCarriageway(s) || route.dividedShare(s) < 1) return [middle, middle];
  const own = crossSection(width).vergeLeftM, other = oppositeAt(route, s, width).pavedInnerM + MEDIAN_VERGE_M;
  return own - other > .2 ? [own, other] : [middle, middle];
}
/** The ground stays this far below a pavement it would otherwise cover: its grid is coarser than the gap between two roads. */
const SETTLE_M = .2, SETTLE_REACH_M = 4.6;
/** Presses the ground down wherever it would still show over a road's pavement, in place. Returns the pavement it looked at. */
function settle(route: WorldRoute, interval: readonly [number, number], anchor: InterchangeTileInput['anchor'], positions: Float32Array, indices: ArrayLike<number>, groundCoordinates: number): Paved {
  paving.count = 0; const seen = new Set<number>(), STEP_M = .4, foot: number[] = [];
  const across = (x: number, z: number, y: number, nx: number, nz: number, from: number, to: number, tilt: number) => { const n = Math.max(1, Math.ceil((to - from) / STEP_M)); for (let k = 0; k <= n; k++) { const o = from + .02 + (to - from - .04) * k / n; pave(x + nx * o - anchor.x, y + tilt * o - anchor.y, z + nz * o - anchor.z); } };
  for (const plan of linkPlans(route, interval[0] - 60, interval[1] + 60)) for (const link of plan.links) for (let i = 1; i < link.rows.length; i++) {
    const a = link.rows[i - 1]!, b = link.rows[i]!, parts = Math.max(1, Math.ceil((b.u - a.u) / STEP_M));
    if (a.s < interval[0] - 60 || a.s > interval[1] + 60) continue;
    for (let k = 0; k < parts; k++) { const t = (k + .5) / parts, m = (p: number, q: number) => p + (q - p) * t; if (m(a.right, b.right) - m(a.left, b.left) > .1) across(m(a.x, b.x), m(a.z, b.z), m(a.y, b.y), m(a.nx, b.nx), m(a.nz, b.nz), m(a.left, b.left), m(a.right, b.right), m(a.tilt, b.tilt)); }
    // The highway beside a road that stands above or below it.
    const f = frameAt(route, a.s), lateral = (a.x - f.x) * f.nx + (a.z - f.z) * f.nz, right = highwaySide(route, a.s, 1), left = highwaySide(route, a.s, -1);
    if (a.beside || lateral > right.verge + 14 || lateral < left.verge - 14 || tunnelTopAt(route, a.s, 0) !== undefined) continue;
    // At the foot of a wall between the two the ground lies level with the highway's verge, or its slope would come through the wall.
    const side = lateral > 0 ? 1 : -1, edge = lateral > 0 ? right : left, turned = (a.nx * f.nx + a.nz * f.nz) * side, near = lateral + (turned > 0 ? a.left : -a.right) * side, gap = (near - edge.verge) * side, drop = a.y - edge.height;
    if (!a.bridge && drop > 1.5 && gap > -.5 && gap < Math.min(7, drop * BANKS.at(-1)!)) for (let s = a.s; s < Math.max(a.s, b.s) + .1; s += 1) { const g = frameAt(route, s); for (let o = .5; o <= gap + 4.5; o += .5) foot.push(g.x + g.nx * (edge.verge + side * o) - anchor.x, edge.height - .1 - anchor.y, g.z + g.nz * (edge.verge + side * o) - anchor.z); }
    for (let s = Math.floor(a.s); s < a.s + 5; s++) { if (seen.has(s)) continue; seen.add(s); const g = frameAt(route, s); const [inner, other] = insideEdges(route, s, g.width, (left.verge + right.verge) / 2);
      const apart = inner > other ? VERGE_ROOM_M : 0;
      across(g.x, g.z, left.height - .3, g.nx, g.nz, left.verge + apart, other - apart, 0); across(g.x, g.z, right.height - .1, g.nx, g.nz, inner + apart, right.verge, 0); }
  }
  const { count } = paving, paved: Paved = { ...paving };
  if (!count) return paved;
  const own: number[] = []; for (let t = 0; t + 2 < indices.length; t += 3) if (indices[t]! * 3 < groundCoordinates && indices[t + 1]! * 3 < groundCoordinates && indices[t + 2]! * 3 < groundCoordinates) own.push(indices[t]!, indices[t + 1]!, indices[t + 2]!);
  // Most of a pavement has no ground near its height: the highest ground in each square says where to look at all.
  const TOP_CELL_M = 8, tops = new Map<number, number>(), topKey = (x: number, z: number) => (Math.floor(x / TOP_CELL_M) + 65536) * 131072 + Math.floor(z / TOP_CELL_M) + 65536;
  const [minX, maxX, minZ, maxZ] = boundsOf(paved), wanted = new Set<number>(), under: number[] = [];
  for (let i = 0; i < count; i++) wanted.add(topKey(paved.x[i]!, paved.z[i]!)); for (let i = 0; i < foot.length; i += 3) wanted.add(topKey(foot[i]!, foot[i + 2]!));
  for (let t = 0; t < own.length; t += 3) {
    const a = own[t]! * 3, b = own[t + 1]! * 3, c = own[t + 2]! * 3; let near = false; const y = Math.max(positions[a + 1]!, positions[b + 1]!, positions[c + 1]!);
    const x0 = Math.max(minX, Math.min(positions[a]!, positions[b]!, positions[c]!)), x1 = Math.min(maxX, Math.max(positions[a]!, positions[b]!, positions[c]!)), z0 = Math.max(minZ, Math.min(positions[a + 2]!, positions[b + 2]!, positions[c + 2]!)), z1 = Math.min(maxZ, Math.max(positions[a + 2]!, positions[b + 2]!, positions[c + 2]!));
    for (let x = Math.floor(x0 / TOP_CELL_M) * TOP_CELL_M; x <= x1; x += TOP_CELL_M) for (let z = Math.floor(z0 / TOP_CELL_M) * TOP_CELL_M; z <= z1; z += TOP_CELL_M) { const k = topKey(x, z); if (!wanted.has(k)) continue; const top = tops.get(k); if (top === undefined || y > top) tops.set(k, y); near = true; }
    if (near) under.push(own[t]!, own[t + 1]!, own[t + 2]!);
  }
  const ground = new SurfaceSampler([{ positions, indices: under }], 8);
  const press = (n: number, xs: ArrayLike<number>, ys: ArrayLike<number>, zs: ArrayLike<number>, step: number, below: number) => {
    for (let pass = 0; pass < 3; pass++) {
      let moved = 0;
      for (let i = 0; i < n; i++) {
        const x = xs[i * step]!, y = ys[i * step + (step > 1 ? 1 : 0)]!, z = zs[i * step + (step > 1 ? 2 : 0)]!; if ((tops.get(topKey(x, z)) ?? -Infinity) < y - .02) continue;
        const hit = ground.sample(x, z, y - .02, y + SETTLE_REACH_M); if (!hit) continue;
        const want = y - below;
        for (let k = 0; k < 3; k++) { const v = under[hit.triangleIndex * 3 + k]! * 3; if (positions[v + 1]! > want) { positions[v + 1] = want; moved++; } }
      }
      if (!moved) break;
    }
  };
  press(foot.length / 3, foot, foot, foot, 3, .05);
  press(count, paved.x, paved.y, paved.z, 1, SETTLE_M);
  // Slopes joined to the ground that hang over a road are left out: a wall stands there.
  const drawn = indices as Uint32Array, middle = (interval[0] + interval[1]) / 2;
  for (let pass = 0; pass < 2; pass++) { dropOver(paved, positions, drawn, groundCoordinates); dropSlivers(route, paved, positions, drawn, groundCoordinates, anchor, middle); }
  // The feet of the slopes follow whatever lies under them down, ground or another road's slope, also halfway to the next foot.
  const beneath = new SurfaceSampler([{ positions, indices: [...drawn] }], 8), sloped = (e: number) => { const r = flatM(positions[e + 6]! - positions[e]!, positions[e + 8]! - positions[e + 2]!); return r > .02 && r < VERGE_M + .1 && positions[e + 7]! <= positions[e + 1]!; };
  for (let e = groundCoordinates; e + 8 < positions.length; e += 9) {
    if (!sloped(e)) continue;
    for (const [t, n] of [[0, e], [.5, e + 9], [.5, e - 9]] as const) {
      if (t && (n < groundCoordinates || n + 8 >= positions.length || !sloped(n) || flatM(positions[n]! - positions[e]!, positions[n + 2]! - positions[e + 2]!) > 16)) continue;
      const at = (k: number) => positions[e + k]! + (positions[n + k]! - positions[e + k]!) * t, dx = at(6) - at(0), dz = at(8) - at(2), reach = flatM(dx, dz); if (reach < .02) continue;
      for (const d of [.08, .3]) { const y = beneath.sample(at(6) + dx / reach * d, at(8) + dz / reach * d, -Infinity, at(7) + .5)?.height; if (y !== undefined && y - VERGE_FOOT_M < at(7)) positions[e + 7] = positions[e + 7]! + (y - VERGE_FOOT_M - at(7)); }
    }
  }
  return paved;
}
/** The square a pavement's points lie in, a little widened for the foot of its walls. */
function boundsOf(paved: Paved): [number, number, number, number] {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (let i = 0; i < paved.count; i++) { a = Math.min(a, paved.x[i]!); b = Math.max(b, paved.x[i]!); c = Math.min(c, paved.z[i]!); d = Math.max(d, paved.z[i]!); }
  return [a - 12, b + 12, c - 12, d + 12];
}
/** Takes the slopes past `from` coordinates off any pavement they cover. */
function dropOver(paved: Paved, positions: Float32Array, indices: Uint32Array, from: number): void {
  const { first, next } = byCell(paved);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3; if (a < from && b < from && c < from) continue;
    const ax = positions[a]!, az = positions[a + 2]!, bx = positions[b]!, bz = positions[b + 2]!, cx = positions[c]!, cz = positions[c + 2]!;
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(det) < 1e-9) continue;
    const ay = positions[a + 1]!, by = positions[b + 1]!, cy = positions[c + 1]!, i1 = Math.floor(Math.max(ax, bx, cx) / CELL_M), j0 = Math.floor(Math.min(az, bz, cz) / CELL_M), j1 = Math.floor(Math.max(az, bz, cz) / CELL_M);
    let over = false;
    for (let i = Math.floor(Math.min(ax, bx, cx) / CELL_M); !over && i <= i1; i++) for (let j = j0; !over && j <= j1; j++) {
      for (let p = first.get((i + 65536) * 131072 + j + 65536) ?? -1; p >= 0; p = next[p]!) {
        const px = paved.x[p]! - cx, pz = paved.z[p]! - cz, u = ((bz - cz) * px + (cx - bx) * pz) / det, v = ((cz - az) * px + (ax - cx) * pz) / det, w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        const h = u * ay + v * by + w * cy - paved.y[p]!; if (h > .003 && h < SETTLE_REACH_M) { over = true; break; }
      }
    }
    if (over) fold(positions, indices, t, from);
  }
}
/** Stands the slope a triangle belongs to upright under its pavement's edge; the triangle goes if it is no slope. Slopes are three points from the edge outwards (vergeProfile). */
function fold(positions: Float32Array, indices: Uint32Array, t: number, from: number): void {
  let moved = false;
  for (let k = 0; k < 3; k++) {
    const v = indices[t + k]! * 3; if (v < from) continue;
    const e = from + Math.floor((v - from) / 9) * 9; if (e === v || e + 8 >= positions.length) continue;
    const reach = flatM(positions[v]! - positions[e]!, positions[v + 2]! - positions[e + 2]!); if (reach < .05 || reach > 4 || positions[v + 1]! > positions[e + 1]!) continue;
    for (const w of [e + 3, e + 6]) { positions[w] = positions[e]! + (positions[w]! - positions[e]!) * .01; positions[w + 2] = positions[e + 2]! + (positions[w + 2]! - positions[e + 2]!) * .01; }
    moved = true;
  }
  if (!moved) indices[t + 1] = indices[t + 2] = indices[t]!;
}
/** The same for slivers thinner than the points are apart: looked at closely where a lower road is near. */
function dropSlivers(route: WorldRoute, paved: Paved, positions: Float32Array, indices: Uint32Array, from: number, anchor: InterchangeTileInput['anchor'], near: number): void {
  const CELL_M = 6, low = paved.low ?? new Map<number, number>(), key = (x: number, z: number) => (Math.floor(x / CELL_M) + 65536) * 131072 + Math.floor(z / CELL_M) + 65536;
  if (!paved.low) for (let i = 0; i < paved.count; i++) { const k = key(paved.x[i]!, paved.z[i]!), y = low.get(k); if (y === undefined || paved.y[i]! < y) low.set(k, paved.y[i]!); }
  paved.low = low;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3; if (a === b || a < from && b < from && c < from) continue;
    const top = Math.max(positions[a + 1]!, positions[b + 1]!, positions[c + 1]!), below = low.get(key((positions[a]! + positions[b]! + positions[c]!) / 3, (positions[a + 2]! + positions[b + 2]! + positions[c + 2]!) / 3));
    if (below === undefined) continue;
    // Only the narrow ones slip through between the points of the pavement (dropOver).
    const level = below > top - .4; { const abx = positions[b]! - positions[a]!, abz = positions[b + 2]! - positions[a + 2]!, acx = positions[c]! - positions[a]!, acz = positions[c + 2]! - positions[a + 2]!, longest = Math.max(flatM(abx, abz), flatM(acx, acz), flatM(abx - acx, abz - acz)); if (Math.abs(abx * acz - abz * acx) / longest > .7 || level && (from > 0 || below > top + .1 || longest < .5)) continue; }
    const at = route.project((positions[a]! + anchor.x), (positions[a + 2]! + anchor.z), near, 2400).chainage, side = Math.max(flatM(positions[b]! - positions[a]!, positions[b + 2]! - positions[a + 2]!), flatM(positions[c]! - positions[a]!, positions[c + 2]! - positions[a + 2]!)), n = Math.max(2, Math.ceil(side / .35));
    let over = false;
    for (let i = 0; i <= n && !over; i++) for (let j = 0; j <= n - i && !over; j++) {
      const u = i / n, v = j / n, w = 1 - u - v, x = positions[a]! * w + positions[b]! * u + positions[c]! * v, y = positions[a + 1]! * w + positions[b + 1]! * u + positions[c + 1]! * v + anchor.y, z = positions[a + 2]! * w + positions[b + 2]! * u + positions[c + 2]! * v;
      const under = linkPavementAt(route, x + anchor.x, z + anchor.z, at); over = under.some(h => y > h.y + (level ? .004 : .05) && y < h.y + SETTLE_REACH_M) && !(level && under.some(h => h.y >= y - .004));
    }
    if (over) fold(positions, indices, t, from);
  }
}
/** The verges without the parts that hang over a pavement. */
function clearOf(route: WorldRoute, paved: Paved, surface: { positions: Float32Array; indices: Uint32Array; uvs: number[] }, anchor: InterchangeTileInput['anchor'], near: number): typeof surface {
  const { positions, indices } = surface; for (let pass = 0; pass < 2; pass++) { dropOver(paved, positions, indices, 0); dropSlivers(route, paved, positions, indices, 0, anchor, near); }
  const kept: number[] = []; for (let t = 0; t + 2 < surface.indices.length; t += 3) if (surface.indices[t] !== surface.indices[t + 1]) kept.push(surface.indices[t]!, surface.indices[t + 1]!, surface.indices[t + 2]!);
  return { ...surface, indices: Uint32Array.from(kept) };
}

type GroundAt = (x: number, z: number) => number | undefined;

function pavement(route: WorldRoute, link: LinkPlan, mine: (i: number) => boolean, road: MeshBuilder, skirts: MeshBuilder, structure: MeshBuilder, groundAt: GroundAt,rails:BankRail[]): void {
  const rows = link.rows, along = grainAlong(link);
  let prev: { strips:number[]; left: number[] | null; right: number[] | null } | null = null;
  const banks = new Map<number[], P3[]>(), places = new Map(rows.map((row, i) => [row, i])), reaches: Partial<Record<1 | -1, Array<{ reach: number; foot: number } | null>>> = {};
  /** The bank at a row, its foot drawn in or out no faster than the road goes along, so that it never juts out between two rows. */
  const bankOf = (row: LinkRow, side: 1 | -1) => {
    let list = reaches[side];
    if (!list) {
      const near = rows.map((_, i) => { for (let k = -20; k <= 20; k++) if (i + k > 0 && i + k < rows.length && mine(i + k)) return true; return false; });
      const found = rows.map((r, i) => near[i] && !r.bridge && !r.hideAll && r.right - r.left >= .05 && !(r.beside && (r.median ? side > 0 : side < 0)) && roomBeside(route, link, r, side > 0 ? r.right : r.left, side, groundAt).below !== undefined ? bankBeside(route, link, r, side > 0 ? r.right : r.left, side, groundAt) : null);
      const reach = found.map(b => b?.reach ?? WALL_VERGE_M);
      for (let i = 1; i < rows.length; i++) reach[i] = Math.min(reach[i]!, reach[i - 1]! + (rows[i]!.u - rows[i - 1]!.u) * .7);
      for (let i = rows.length - 2; i >= 0; i--) reach[i] = Math.min(reach[i]!, reach[i + 1]! + (rows[i + 1]!.u - rows[i]!.u) * .7);
      list = reaches[side] = found.map((b, i) => {
        if (!b || reach[i]! > b.reach - .01) return b;
        const r = rows[i]!, [x, , z] = linkPoint(r, side > 0 ? r.right : r.left), at = (d: number) => groundAt(x + r.nx * side * d, z + r.nz * side * d) ?? b.foot;
        return { reach: reach[i]!, foot: Math.min(at(reach[i]!), at(reach[i]! + .4)) };
      });
    }
    return list[places.get(row)!] ?? null;
  };
  /** Whether a wing wall stands along this edge here: it holds the earth, and a slope hung on it would stand out from it over the bank. */
  const winged = wingsOf(route, link), heldAt = (row: LinkRow, side: 1 | -1) => { const i = places.get(row)!; return !!winged[side][i] || !!winged[side][i + 1]; };
  /** A verge beside a pavement edge, unless another road or the highway is there. */
  const verge = (row: LinkRow, side: 1 | -1): number[] | null => {
    if (row.bridge || row.hideAll || (row.beside && (row.median ? side > 0 : side < 0)) || heldAt(row, side)) return null;
    const o = side > 0 ? row.right : row.left, edge = linkPoint(row, o), out: [number, number] = [row.nx * side, row.nz * side], { room, below } = roomBeside(route, link, row, o, side, groundAt);
    if (room < .1 && below === undefined) return null;
    const bank = below === undefined ? null : bankOf(row, side);
    const points = (bank ? bankProfile(edge, out, bank) : vergeProfile(edge, out, groundAt, below === undefined ? Math.min(VERGE_M, room) : WALL_VERGE_M)).points, ring = points.map(p => skirts.vertex(p, p[0] / 600, p[2] / 600));
    if (bank) banks.set(ring, points); return ring;
  };
  /** The end of a bank: a face down into the ground, for its long side would stand open there. */
  const closed = (ring: number[] | null, along: 1 | -1, row: LinkRow) => { const points = ring && banks.get(ring); if (points) join(ring, vergeEnd(points, [-row.nz * along, row.nx * along], groundAt).map(p => skirts.vertex(p, p[0] / 600, p[2] / 600))); };
  const join = (a: number[] | null, b: number[] | null) => { if (a && b) for (let k = 1; k < a.length; k++) { skirts.up(a[k - 1]!, b[k - 1]!, a[k]!); skirts.up(a[k]!, b[k - 1]!, b[k]!); } };
  /** Where a verge stops against another pavement it narrows to nothing over the next row, so its end never stands open. */
  const thin = (row: LinkRow, side: 1 | -1): number[] | null => {
    if (row.bridge || (row.beside && (row.median ? side > 0 : side < 0))) return null;
    const edge = linkPoint(row, side > 0 ? row.right : row.left);
    const verge = vergeProfile(edge, [row.nx * side, row.nz * side], groundAt, .06);
    // At a twin tunnel a steep verge can cut through a ramp above the portal.
    // Settle its taper as deeply as the ground beneath the crossing pavement.
    const drop = !route.undivided && verge.fall > WALL_DROP_M && tunnelTopAt(route, row.s, BANK_REACH_M) !== undefined ? SETTLE_M : .14;
    return verge.points.map(p => skirts.vertex([p[0], p[1] - drop, p[2]], p[0] / 600, p[2] / 600));
  };
  let last = -1;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!, needed = (i > 0 && mine(i)) || (i + 1 < rows.length && mine(i + 1));
    if (!needed || row.right - row.left < .05) { prev = null; continue; }
    // A row goes where the road between its neighbours is as good as straight.
    if (prev && i - last < 2 && i + 1 < rows.length && mine(i) && mine(i + 1) && rows.slice(last + 1, i + 1).every(r => plain(rows[last]!, r, rows[i + 1]!))) continue;
    // Each lane owns both of its texture coordinates. A widening shoulder
    // therefore cannot interpolate a different asphalt phase across a lane.
    const cuts=trials.seams==="now"||link.spec.kind==="rail"||link.spec.kind==="path"?[row.left,row.right]:laneCuts(row,Math.max(link.spec.lanes,...(link.spec.laneBands??[]).map(b=>b[2])),!!link.spec.laneBands),strips:number[]=[];
    for(let k=1;k<cuts.length;k++){
      const phase=(k-1)*.37;
      for(const o of [cuts[k-1],cuts[k]])
        strips.push(road.vertex(linkPoint(row,o),trials.seams==='b'&&cuts.length>2
          ?laneTexture(k-1,cuts[k]-cuts[k-1],o===cuts[k-1]?-1:1)
          :grainAt(row,o)+phase,along(row)));
    }
    const now={strips,left:verge(row,-1),right:verge(row,1)};
    if (prev && mine(i)) {
      for(let k=0;k<strips.length;k+=2){
        const a=prev.strips[k],b=prev.strips[k+1],c=strips[k+1],d=strips[k];
        road.up(a,b,c);road.up(a,c,d);
      }
      for (const [side, a, b] of [[-1, prev.left, now.left], [1, prev.right, now.right]] as const) { if (a || b) join(a ?? thin(rows[last]!, side), b ?? thin(row, side)); if (a && !b) closed(a, 1, rows[last]!); if (b && !a) closed(b, -1, row); }
    }
    prev = now; last = i;
  }
  const beams = new Beams(structure);
  for (const side of [-1, 1] as const) {
    if(link.spec.kind==='road'||link.spec.kind==='ramp'){
      const shoulder=(r:LinkRow)=>side>0?r.right-r.laneRight:r.laneLeft-r.left;
      const clear=(r:LinkRow)=>!r.bridge&&!r.beside&&!r.hideAll&&!(side>0?r.hideRight:r.hideLeft)&&!heldAt(r,side)&&!roadBeyond(route,link,r,side);
      const section=(r:LinkRow):P3[]=>{
        const edge=side>0?r.right:r.left;
        return [[-.06,-.22],[.23,-.22],[.18,.82],[.02,.82]].map(([o,h])=>linkPoint(r,edge+o*side,h));
      };
      for(let i=1;i<rows.length&&rails.length<MOST_RAILS;i++){
        if(!mine(i))continue;
        const a=rows[i-1],b=rows[i],u=bankOf(a,side),v=bankOf(b,side);
        if(!u||!v||mappedLinkBarrierParts(route.id,link,a,b,side).length||!needsBarrier(a.y-u.foot,b.y-v.foot,shoulder(a),shoulder(b))||!clear(a)||!clear(b))continue;
        const edge=(r:LinkRow)=>linkPoint(r,side>0?r.right:r.left,0);
        rails.push({from:edge(a),to:edge(b),out:[b.nx*side,b.nz*side],a:section(a),b:section(b)});
      }
    }
    const low = (row: LinkRow) => row.bridge || heldAt(row, side) || row.hideAll || row.right - row.left < .05 || (row.beside && (row.median ? side > 0 : side < 0)) || bankOf(row, side) ? undefined : roomBeside(route, link, row, side > 0 ? row.right : row.left, side, groundAt).below;
    const on = (i: number) => i > 0 && mine(i) || i + 1 < rows.length && mine(i + 1), below = rows.map((row, i) => on(i) ? low(row) : undefined);
    // One wall instead of a row of stumps: short gaps close, single rows go.
    for (let i = 1; i < rows.length; i++) if (below[i] === undefined && below[i - 1] !== undefined) {
      let j = i; while (j < rows.length && j - i < 4 && below[j] === undefined && on(j)) j++;
      if (j < rows.length && below[j] !== undefined) for (let k = i; k < j; k++) { const row = rows[k]!; if (!row.bridge && !heldAt(row, side) && !row.hideAll && !(row.beside && (row.median ? side > 0 : side < 0))) below[k] = below[i - 1]! + (below[j]! - below[i - 1]!) * (k - i + 1) / (j - i + 1); }
    }
    // Up to the first row of a bridge's own side wall: without that step the two stood five metres apart.
    const walled = below.map(h => h !== undefined);
    rows.forEach((row, i) => {
      const next = walled[i - 1] ? below[i - 1] : walled[i + 1] ? below[i + 1] : undefined;
      if (walled[i] || next === undefined || row.bridge || row.hideAll || !heldAt(row, side)) return;
      below[i] = Math.min(next, roomBeside(route, link, row, side > 0 ? row.right : row.left, side, groundAt).below ?? next);
    });
    for (let i = 1; i < rows.length; i++) {
      const from = below[i - 1], to = below[i], a = rows[i - 1]!, row = rows[i]!;
      if(!mine(i))continue;
      const mapped=mappedLinkBarrierParts(route.id,link,a,row,side);
      if((from===undefined||to===undefined)&&!mapped.length)continue;
      if(roadBeyond(route,link,a,side)||roadBeyond(route,link,row,side))continue;
      if(from===undefined||to===undefined){
        if(mapped.length&&!heldAt(a,side)&&!heldAt(row,side))for(const {fraction,height} of mapped){
          const section=(r:LinkRow):P3[]=>[[0,-.10],[PARAPET_WIDTH_M,-.10],[PARAPET_WIDTH_M,height],[0,height]].map(([o,h])=>linkPoint(r,(side>0?r.right:r.left)+side*o,h));
          const x=section(a),y=section(row),at=(t:number)=>x.map((p,k)=>p.map((v,j)=>v+(y[k]![j]!-v)*t) as P3);
          // The source run belongs solely to the outside shoulder, including
          // the extra lane at the merge. Never create a wall in usable mainline pavement.
          const clear=[fraction[0],(fraction[0]+fraction[1])/2,fraction[1]].every(t=>{
            const ring=at(t),p=ring[0]!,q=ring[1]!,s=a.s+(row.s-a.s)*t;
            return [p,q].every(v=>!onHighway(route,v[0],v[1],v[2],s)&&!linkPavementAt(route,v[0],v[2],s,.1).some(h=>h.plan!==link&&h.lane&&Math.abs(h.y-v[1])<1.5));
          });
          if(clear)beams.add(`mapped-collector${side}`,at(fraction[0]),at(fraction[1]),{bottom:true});
        }
        continue;
      }
      const p = linkPoint(a, side > 0 ? a.right + .25 : a.left - .25), q = linkPoint(row, side > 0 ? row.right + .25 : row.left - .25);
      if ([0, .5, 1].some(t => linkPavementAt(route, p[0] + (q[0] - p[0]) * t, p[2] + (q[2] - p[2]) * t, row.s, .3).some(h => h.plan !== link && h.y < p[1] - 2) || highwayUnder(route, p[0] + (q[0] - p[0]) * t, p[2] + (q[2] - p[2]) * t, row) || onHighway(route, p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t, row.s))) continue; // It would stand in the road below, or across the highway it meets on a bridge.
      wall(beams, `side${side}`, linkPoint(a, side > 0 ? a.right : a.left), linkPoint(row, side > 0 ? row.right : row.left), [a.nx * side, a.nz * side], [row.nx * side, row.nz * side], [from, to]);
    }
  }
  beams.done();
  // The verge runs round a road's open end.
  for (const [i, on, highway] of [[0, link.spec.startsOn, link.spec.leaves], [rows.length - 1, link.spec.endsOn, link.spec.joins]] as const) {
    const row = rows[i]!;
    if (link.spec.meets === (i === 0 ? 'start' : 'end') || (row.bridge && link.spec.kind !== 'path') || row.hideAll || !(i === 0 ? mine(1) : mine(i))) continue;
    const back = i === 0 ? 1 : -1, tx = -row.nz, tz = row.nx;
    if (on || highway) {
      // Where it meets another road its verges run out along that road's edge.
      for (const side of [-1, 1] as const) { const ring = verge(row, side); if (ring) join(ring, vergeEnd(vergeProfile(linkPoint(row, side > 0 ? row.right : row.left), [row.nx * side, row.nz * side], groundAt).points, [-tx * back, -tz * back], groundAt).map(p => skirts.vertex(p, p[0] / 600, p[2] / 600))); }
      continue;
    }
    const out: [number, number] = [-tx * back, -tz * back];
    const tip = (row.left + row.right) / 2, [ex, , ez] = linkPoint(row, tip);
    const occupied = linkPavementAt(route, ex + out[0] * VERGE_M, ez + out[1] * VERGE_M, row.s).some(h => h.plan !== link);
    if (occupied && link.spec.kind !== 'path') continue;
    if (link.spec.kind === 'path' && linkPavementAt(route, ex, ez, row.s, .3).some(h => h.plan !== link && h.plan.spec.kind !== 'path')) continue;
    // Grade the transition to the painted continuation along the road. A
    // normal sideways verge is too short where the natural ground falls away.
    let reach = occupied ? 1 : VERGE_M;
    if ((link.spec.goesOn || link.spec.kind === 'path') && link.spec.meets !== (i ? 'end' : 'start')) {
      const drop = row.y - (groundAt(ex + out[0] * 3, ez + out[1] * 3) ?? row.y);
      // A road cut off high above the land, and a walkway that has just cleared a lower road, get a bank
      // as long as their height needs, subject to the pavement checks below.
      if (drop > .3 && drop < 9) {
        const limit = Math.min(32, Math.max(6, drop * 7));
        for (let d = 3; d <= limit; d++) {
          const x = ex + out[0] * d, z = ez + out[1] * d;
          const near = route.project(x, z, row.s, 100);
          if (near.distance < Math.abs(highwaySide(route, near.chainage, near.lateral > 0 ? 1 : -1).verge) + 5 ||
            linkPavementAt(route, x, z, row.s, 4).some(h => h.plan !== link)) break;
          reach = d;
        }
      }
    }
    // From one side's verge round both corners to the other's.
    let last: number[] | null = verge(row, -1);
    for (const o of [row.left, tip, row.right]) {
      const points = vergeProfile(linkPoint(row, o), out, groundAt, reach).points;
      // Carry the landing just under the walkway. A butt joint between the
      // narrow cap and the deck can leave a gap after tile-frame rounding.
      if (link.spec.kind === 'path') {
        const top = points[0]!;
        top[0] -= out[0] * .25; top[2] -= out[1] * .25; top[1] -= .065;
      }
      const c = points.map(p => skirts.vertex(p, p[0] / 600, p[2] / 600));
      join(last, c); last = c;
    }
    join(last, verge(row, 1));
  }
  // At a bridge the verge ends in the ground beside the abutment.
  for (let i = 1; i < rows.length; i++) if (mine(i) && rows[i]!.bridge !== rows[i - 1]!.bridge) {
    const row = rows[i]!.bridge ? rows[i - 1]! : rows[i]!, sign = rows[i]!.bridge ? 1 : -1;
    for (const side of [-1, 1] as const) {
      if (heldAt(row, side)) continue;
      const o = side > 0 ? row.right : row.left; const beside = roomBeside(route, link, row, o, side, groundAt); if (beside.room < .1 || beside.below !== undefined) continue;
      const points = vergeProfile(linkPoint(row, o), [row.nx * side, row.nz * side], groundAt).points;
      const end = vergeEnd(points, [-row.nz * sign, row.nx * sign], groundAt);
      if (linkPavementAt(route, end[2]![0], end[2]![2], row.s).some(h => h.y < row.y - WALL_DROP_M && !h.row.bridge)) continue;
      join(points.map(p => skirts.vertex(p, p[0] / 600, p[2] / 600)), end.map(p => skirts.vertex(p, p[0] / 600, p[2] / 600)));
    }
  }
}

/** Whether two rows of one road are far apart along it: a loop that passes back under its own bridge is another road there. */
const elsewhere = (a: LinkRow, b: LinkRow): boolean => Math.abs(a.u - b.u) > LOOP_M;
/** Which edges of a link have a wing wall between a row and the one before it, by side: beside the earth behind an abutment, unless a road or the highway is in its place. */
const wings = new WeakMap<LinkPlan, Record<1 | -1, readonly boolean[]>>();
export function wingsOf(route: WorldRoute, link: LinkPlan): Record<1 | -1, readonly boolean[]> {
  const known = wings.get(link); if (known) return known;
  const rows = link.rows, away = (x: number, z: number, margin: number, s: number) => linkPavementAt(route, x, z, s, margin);
  const of = (side: 1 | -1) => rows.map((b, i) => {
    const a = rows[i - 1]; if (!a || a.bridge && b.bridge) return false;
    if (a.bridge === b.bridge && !rows.some((r, k) => r.bridge && Math.abs(r.u - (a.u + b.u) / 2) < RETURN_M && k !== i && k !== i - 1)) return false;
    // The full-width body also carries the side face above an obstruction.
    if(solidEnds())return true;
    const e = (r: LinkRow) => side > 0 ? r.right : r.left, o = .25 * side;
    if (edgeBlocked(route, link, a, side) || edgeBlocked(route, link, b, side)) return false;
    return ![a, b, null].some(q => { const x = q ? q.x + q.nx * (e(q) + o) : (a.x + b.x + a.nx * (e(a) + o) + b.nx * (e(b) + o)) / 2, z = q ? q.z + q.nz * (e(q) + o) : (a.z + b.z + a.nz * (e(a) + o) + b.nz * (e(b) + o)) / 2; return highwayUnder(route, x, z, a) || away(x, z, .4, a.s).some(h => (h.plan !== link || elsewhere(h.row, a)) && h.y < a.y - 2); });
  });
  const made = { 1: of(1), [-1]: of(-1) } as Record<1 | -1, readonly boolean[]>; wings.set(link, made); return made;
}
/** Whether another road goes on from this edge at its own level, or the highway's own pavement. */
function edgeBlocked(route: WorldRoute, link: LinkPlan, r: LinkRow, side: 1 | -1): boolean {
  const e = side > 0 ? r.right : r.left;
  if(r.sharedPathInner===side)return true;
  return r.beside && (r.median ? side > 0 : side < 0) || r.hideAll || linkPavementAt(route, r.x + r.nx * (e + side * .3), r.z + r.nz * (e + side * .3), r.s, .15).some(h => h.plan !== link && !(link.spec.sharedDeck&&!link.spec.sharedDeckPath&&h.plan.spec.sharedDeckPath&&h.row.sharedPathInner!==undefined) && Math.abs(h.y - r.y) < 1.6);
}

/** Whether the middle row of three says nothing the other two do not: both edges within 2 cm of straight, and the same kind of road. */
function plain(a: LinkRow, b: LinkRow, c: LinkRow): boolean {
  if ([a, c].some(r => r.bridge !== b.bridge || r.beside !== b.beside || r.hideAll !== b.hideAll || r.hideLeft !== b.hideLeft || r.hideRight !== b.hideRight || r.right - r.left < .05)) return false;
  const t = (b.u - a.u) / (c.u - a.u);
  return (['left', 'right'] as const).every(side => { const p = linkPoint(a, a[side]), q = linkPoint(b, b[side]), r = linkPoint(c, c[side]); return Math.hypot(...q.map((v, k) => v - p[k]! - (r[k]! - p[k]!) * t)) < .02; });
}

/** Whether a point of a row lies almost at the highway's verge. */
function besideHighway(route: WorldRoute, row: LinkRow, o: number): boolean {
  const f = frameAt(route, row.s), lateral = (row.x + row.nx * o - f.x) * f.nx + (row.z + row.nz * o - f.z) * f.nz;
  return lateral < highwaySide(route, row.s, 1).verge + 2 && lateral > highwaySide(route, row.s, -1).verge - 2;
}

/** Free ground beside a pavement edge before the next pavement, up to a verge's width, and the height of that pavement, or of the ground, where it lies lower than a slope could reach. */
function roomBeside(route: WorldRoute, link: LinkPlan, row: LinkRow, o: number, side: 1 | -1, groundAt: GroundAt): { room: number; below?: number } {
  const f = frameAt(route, row.s), r = highwaySide(route, row.s, 1), l = highwaySide(route, row.s, -1), y = row.y + row.tilt * o, onBridge = route.sample(row.s).structure === 'bridge';
  let free = 0;
  for (const d of [0, .15, .6, 1.2, 1.9, VERGE_M]) {
    const x = row.x + row.nx * (o + side * d), z = row.z + row.nz * (o + side * d), lateral = (x - f.x) * f.nx + (z - f.z) * f.nz;
    const beside = linkPavementAt(route, x, z, row.s).filter(h => h.plan !== link && !h.row.bridge).map(h => h.y);
    if (!onBridge && (!row.median || lateral > crossSection(f.width).vergeLeftM || lateral < oppositeAt(route, row.s, f.width).pavedInnerM + MEDIAN_VERGE_M) && lateral < r.verge - .01 && lateral > l.verge + .01 && Math.abs((x - f.x) * f.tx + (z - f.z) * f.tz) < 8) beside.push((lateral > 0 ? r : l).height);
    if (beside.some(h => Math.abs(h - y) < WALL_DROP_M || h > y && h - y < 2)) break;
    const low = beside.filter(h => h < y && h > y - 16);
    if (low.length) return { room: free, below: Math.max(...low) };
    free = d;
  }
  // Where a road below keeps the ground from sloping up to this one, a wall stands too.
  if (free > 2 && !row.bridge) { const at = (d: number) => groundAt(row.x + row.nx * (o + side * d), row.z + row.nz * (o + side * d)), near = at(1.5), foot = at(3.5); if (near !== undefined && foot !== undefined && (y - near > 1.9 && y - foot > 3 || y - near > .9 && y - foot > 2.1 && besideHighway(route, row, o + side * 3.5))) return { room: free, below: Math.min(near, foot) }; }
  return { room: free };
}

/** How far out a grassed bank from a high pavement edge meets the ground, and the ground's height there; null where another road or the highway comes first, which takes a wall. */
function bankBeside(route: WorldRoute, link: LinkPlan, row: LinkRow, o: number, side: 1 | -1, groundAt: GroundAt): { reach: number; foot: number } | null {
  // Beside a bridge the abutment's walls hold the earth.
  if (link.rows.some(q => q.bridge && Math.abs(q.u - row.u) < BANK_REACH_M)) return null;
  const [ex, y, ez] = linkPoint(row, o), f = frameAt(route, row.s), r = highwaySide(route, row.s, 1), l = highwaySide(route, row.s, -1), found: Array<{ reach: number; foot: number } | null> = BANKS.map(() => null);
  for (let d = .5; d <= BANK_REACH_M; d += .5) {
    const x = ex + row.nx * side * d, z = ez + row.nz * side * d, lateral = (x - f.x) * f.nx + (z - f.z) * f.nz, ground = groundAt(x, z);
    if (ground === undefined || lateral < r.verge + .4 && lateral > l.verge - .4 || linkPavementAt(route, x, z, row.s, .4).some(h => h.plan !== link && h.y < y + 1)) break;
    const choice=supportFor(y-ground,d);
    if(choice==="grass"||choice==="riprap"&&d>=BANK_REACH_M-.5)return {reach:d,foot:ground};
    // As high as a deck would stand and no deck there, since the hollow is too long for one: a bank, as steep as it has to be.
    if(choice!=="grade"&&choice!=="deck")continue;
    BANKS.forEach((slope, k) => { if (!found[k] && ground >= y - d / slope) found[k] = { reach: d, foot: Math.min(ground, groundAt(x + row.nx * side * .4, z + row.nz * side * .4) ?? ground) }; });
    if (found[0]) break;
  }
  return found.find(b => !!b) ?? null;
}
function bankProfile(edge: P3, out: readonly [number, number], bank: { reach: number; foot: number }): { points: P3[] } {
  const foot = Math.min(bank.foot, edge[1] - .1) - .45, at = (d: number, y: number): P3 => [edge[0] + out[0] * d, y, edge[2] + out[1] * d];
  return { points: [edge, at(bank.reach * .3, edge[1] + (foot - edge[1]) * .24), at(bank.reach + .4, foot)] };
}

/**
 * Slabs, parapets and walls that run on from row to row: laid as one body. Rows in line with their
 * neighbours are left out and the faces between them are not built, since nobody can see those.
 */
export class Beams {
  private runs = new Map<string, { at: P3[][]; skip: { top?: boolean; bottom?: boolean } }>();
  constructor(private structure: MeshBuilder) {}
  /** From one cross-section to the next: corners low near side, low far side, high far side, high near side. */
  add(key: string, a: P3[], b: P3[], skip: { top?: boolean; bottom?: boolean } = {}): void {
    let run = this.runs.get(key); const last = run?.at.at(-1);
    if (run && last && !a.every((p, k) => apart(p, last[k]!) < BEAM_JOIN_M)) { this.lay(run); run = undefined; }
    if (!run) this.runs.set(key, run = { at: [a], skip });
    run.at.push(b);
  }
  done(): void { for (const run of this.runs.values()) this.lay(run); this.runs.clear(); }
  private lay({ at, skip }: { at: P3[][]; skip: { top?: boolean; bottom?: boolean } }): void {
    for (let i = 0, end = at.length - 1; i < end;) {
      let j = i + 1; while (j < end && j - i < BEAM_ROWS && inLine(at, i, j + 1)) j++;
      const a = at[i]!, b = at[j]!;
      this.structure.box([a[0]!, b[0]!, b[1]!, a[1]!, a[3]!, b[3]!, b[2]!, a[2]!], { ...skip, near: i > 0, far: j < end });
      i = j;
    }
  }
}
const BEAM_JOIN_M = .08, BEAM_OFF_M = .025, BEAM_ROWS = 6;
const apart = (p: P3, q: P3): number => Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]));
/** Whether every cross-section between two of a run lies on the straight from one to the other. */
function inLine(at: P3[][], i: number, j: number): boolean {
  const a = at[i]!, b = at[j]!;
  for (let k = i + 1; k < j; k++) {
    const mid = at[k]!, dx = b[0]![0] - a[0]![0], dz = b[0]![2] - a[0]![2], t = ((mid[0]![0] - a[0]![0]) * dx + (mid[0]![2] - a[0]![2]) * dz) / (dx * dx + dz * dz || 1);
    for (let c = 0; c < 4; c++) if (apart(mid[c]!, [a[c]![0] + (b[c]![0] - a[c]![0]) * t, a[c]![1] + (b[c]![1] - a[c]![1]) * t, a[c]![2] + (b[c]![2] - a[c]![2]) * t]) > BEAM_OFF_M) return false;
  }
  return true;
}

/** A concrete wall along a pavement edge above a lower road, with a low parapet where the drop is more than a car could take. */
/** The ring at a station is owned by the station, not by either segment.
 * Use its own normal and drop so curved walls and changes in parapet height
 * meet exactly even when adjacent runs are streamed into different tiles. */
export function retainingWallSection(p:P3,out:readonly [number,number],foot:number):P3[]{
  const at=(d:number,y:number):P3=>[p[0]+out[0]*d,y,p[2]+out[1]*d];
  const t=Math.max(0,Math.min(1,(p[1]-foot-1)/.4)),top=.12+(PARAPET_M-.12)*t;
  return [at(0,foot-.7),at(PARAPET_WIDTH_M,foot-.7),at(PARAPET_WIDTH_M,p[1]+top),at(0,p[1]+top)];
}
function wall(beams:Beams,key:string,a:P3,b:P3,outA:readonly [number,number],outB:readonly [number,number],foot:readonly [number,number]):void{
  beams.add(key,retainingWallSection(a,outA,foot[0]),retainingWallSection(b,outB,foot[1]),{bottom:true});
}
/** Whether another road runs on from this pavement edge at its own level: a wall there would stand in the way. */
function roadBeyond(route: WorldRoute, link: LinkPlan | null, row: LinkRow, side: 1 | -1): boolean {
  const o = side > 0 ? row.right : row.left;
  return [-.3, .25, .9].some(d => { const [x, y, z] = linkPoint(row, o + side * d); return linkPavementAt(route, x, z, row.s).some(h => h.plan !== link && Math.abs(h.y - y) < 1.5); });
}
/** Walls where the highway's own edge stands above a lower road. */
export function highwayWalls(route: WorldRoute, interval: readonly [number, number], structure: MeshBuilder): void {
  const STEP_M = 5, beams = new Beams(structure);
  for (const side of [1, -1] as const) {
    let last: { p: P3; low: number; out:readonly [number,number] } | null = null;
    // Like link pavement, the complete segment belongs to the tile containing its midpoint.
    // Non-grid tile boundaries must not remove the segment that crosses them.
    const first=Math.max(0,Math.floor((interval[0]-STEP_M/2)/STEP_M)*STEP_M);
    for (let s = first; s <= Math.min(route.length,interval[1]+STEP_M); s += STEP_M) {
      const low = lowerRoadBeside(route, s, side); if (low === undefined) { last = null; continue; }
      const f = frameAt(route, s), e = highwaySide(route, s, side), open = [-.3, .25, .9].some(d => linkPavementAt(route, f.x + f.nx * (e.verge + side * d), f.z + f.nz * (e.verge + side * d), s).some(h => Math.abs(h.y - e.height) < 1.5 || d < .5 && h.y < e.height - 3)); if (open) { last = null; continue; }
      const p: P3 = [f.x + f.nx * e.verge, e.height - .05, f.z + f.nz * e.verge];
      const out=[f.nx*side,f.nz*side] as const;
      if (last && s-STEP_M/2>=interval[0] && s-STEP_M/2<interval[1]) wall(beams, `highway${side}`, last.p, p, last.out,out, [last.low, low]);
      last = { p, low,out };
    }
  }
  beams.done();
}

/** Deck, parapets, abutments with their return walls and piers of a link's bridges. */
function bridge(route: WorldRoute, plan: GroupPlan, link: LinkPlan, mine: (i: number) => boolean, structure: MeshBuilder, groundAt: GroundAt): void {
  const rows = link.rows, deck = LINK_DECK_M[link.spec.kind], wall = link.spec.kind === 'path' ? 1.2 : PARAPET_M, others = (x: number, z: number, margin: number, s: number, row: LinkRow) => linkPavementAt(route, x, z, s, margin).filter(h => h.plan !== link || elsewhere(h.row, row));
  const beams = new Beams(structure), winged = wingsOf(route, link);
  const slab = (key: string, a: LinkRow, b: LinkRow, oa: [number, number], ob: [number, number], lo: (r: LinkRow, o: number) => number, hi: (r: LinkRow, o: number) => number, skip: { top?: boolean; bottom?: boolean } = {}) => {
    const at = (r: LinkRow, o: number, y: number): P3 => [r.x + r.nx * o, y, r.z + r.nz * o], section = (r: LinkRow, o: [number, number]): P3[] => [at(r, o[0], lo(r, o[0])), at(r, o[1], lo(r, o[1])), at(r, o[1], hi(r, o[1])), at(r, o[0], hi(r, o[0]))];
    beams.add(key, section(a, oa), section(b, ob), skip);
  };
  const depths=new Map<LinkRow,number>();
  function depth(r:LinkRow){
    // Where a lane narrows to nothing on the highway's bridge it ends in the air: no wall goes down from there.
    if(r.bridge||r.beside&&route.sample(r.s).structure==='bridge')return deck;
    const known=depths.get(r);
    if(known!==undefined)return known;
    let value=deck;
    const n=Math.ceil(r.right-r.left+2);
    for(let j=0;j<=n;j++){
      const o=r.left-1+(r.right-r.left+2)*j/n;
      const [x,y,z]=linkPoint(r,o);
      if(highwayUnder(route,x,z,r)||others(x,z,1,r.s,r).some(h=>h.y<y-2)){
        depths.set(r,deck);
        return deck;
      }
      value=Math.max(value,y-(groundAt(x,z)??y-4)+.7+WATER_BED_M);
    }
    depths.set(r,value);
    return value;
  }
  const top = (r: LinkRow, o: number) => r.y + r.tilt * o;
  for (let i = 1; i < rows.length; i++) {
    if (!mine(i)) continue;
    const a = rows[i - 1]!, b = rows[i]!, on = a.bridge && b.bridge;
    if (on && !solidEnds()) slab('deck', a, b, [a.left - PARAPET_WIDTH_M, a.right + PARAPET_WIDTH_M], [b.left - PARAPET_WIDTH_M, b.right + PARAPET_WIDTH_M], (r, o) => top(r, o) - deck, (r, o) => top(r, o) - .05, { top: true });
    // Return walls carry the parapet on over the earth behind the abutment.
    const near = !on && rows.some((r, k) => r.bridge && Math.abs(r.u - (a.u + b.u) / 2) < RETURN_M && k !== i && k !== i - 1);
    if (!on && !near && a.bridge === b.bridge) continue;
    // Consecutive sections share both corners at every station. A short
    // suspended return over a lower lane uses the same soffit as the deck.
    const solid=solidEnds();
    if(solid){
      // Where another road goes on at this level, the body ends at the pavement and stays under that road.
      const edge=(r:LinkRow):[number,number]=>[r.left-(edgeBlocked(route,link,r,-1)?0:PARAPET_WIDTH_M),r.right+(edgeBlocked(route,link,r,1)?0:PARAPET_WIDTH_M)];
      // Beside the highway the pavement is drawn to its height, some centimetres off the plan's.
      const under=(r:LinkRow,o:number)=>{const [x,y,z]=linkPoint(r,o);return Math.min(y-(r.beside?.09:.035),...others(x,z,1.2,r.s,r).filter(h=>h.y<y&&h.y>y-1.6).map(h=>h.y-.06));};
      slab("body",a,b,edge(a),edge(b),(r,o)=>top(r,o)-depth(r),under);
    }
    for (const side of [-1, 1] as const) {
      if(on&&isBurnabyLakeOverpass(link.spec))continue;
      const e = (r: LinkRow) => side > 0 ? r.right : r.left; if (edgeBlocked(route, link, a, side) || edgeBlocked(route, link, b, side)) continue;
      const span = (r: LinkRow): [number, number] => side > 0 ? [r.right, r.right + PARAPET_WIDTH_M] : [r.left - PARAPET_WIDTH_M, r.left];
      slab(`parapet${side}`, a, b, span(a), span(b), (r, o) => top(r, o) - .1, (r, o) => top(r, o) + wall, { bottom: true });
      // Sink existing foundations below the deepest possible finished bed.
      // Mapped water lowers the terrain after these meshes have been built.
      if (!solid && winged[side][i]) slab(`wing${side}`, a, b, span(a), span(b), r => { const other = r === a ? b : a, low = [0, .5].flatMap(t => [0, .45, 1.1, 1.9].map(d => { const o = e(r) + side * d, p = e(other) + side * d; return groundAt(r.x + r.nx * o + (other.x + other.nx * p - r.x - r.nx * o) * t, r.z + r.nz * o + (other.z + other.nz * p - r.z - r.nz * o) * t) ?? Infinity; })); const foot = Math.min(...low); return Math.min(foot === Infinity ? r.y - 4 : foot, r.y - .2) - .7 - WATER_BED_M; }, (r, o) => top(r, o) - .1);
    }
  }
  // Abutments at each end of a bridge, piers between.
  let open = -1;
  for (let i = 0; i <= rows.length; i++) {
    const on = i < rows.length && rows[i]!.bridge;
    if (on && open < 0) open = i;
    if (on || open < 0) continue;
    const first = open, last = i - 1; open = -1;
    for (const [k, into] of [[first, 1], [last, -1]] as const) {
      const row = rows[k]!; if (k === 0 || k === rows.length - 1 || !mine(into > 0 ? k : k + 1)) continue;
      const tx = -row.nz * into, tz = row.nx * into, back: LinkRow = { ...row, x: row.x - tx * 1.2, z: row.z - tz * 1.2 };
      // Check the whole footing, including the metre beyond both deck edges.
      // A skew crossing can miss all three old probes, especially on a side road.
      const width = row.right - row.left + 2, samples = Math.ceil(width);
      let obstructed = false;
      for (let j = 0; j <= samples && !obstructed; j++) {
        const o = row.left - 1 + width * j / samples;
        const x = row.x + row.nx * o - tx * .6, z = row.z + row.nz * o - tz * .6;
        obstructed = highwayUnder(route, x, z, row) || others(x, z, 1, row.s, row).some(h => h.y < row.y - deck);
      }
      if (obstructed||solidEnds()) continue;
      const foot = Math.min(...[row.left - 1, row.left, (row.left + row.right) / 2, row.right, row.right + 1].flatMap(o => [-.6, .3, 1, 1.9].map(d => groundAt(row.x + row.nx * o + tx * d, row.z + row.nz * o + tz * d) ?? row.y - 6))) - .8;
      if (row.y - deck - foot > .4) slab(`abutment${k}`, back, row, [row.left - 1, row.right + 1], [row.left - 1, row.right + 1], () => foot - WATER_BED_M, (r, o) => top(r, o) - deck + .02);
    }
    const from = rows[first]!.u, to = rows[last]!.u, count = isBurnabyLakeOverpass(link.spec)?0:Math.floor((to - from) / PIER_SPACING_M);
    for (let n = 1; n <= count; n++) {
      const want = from + (to - from) * n / (count + 1);
      // The nearest place to the even spacing where the pier's foot misses every road below.
      const clear = (row: LinkRow) => !(link.spec.sharedDeckPath&&row.sharedPathInner!==undefined) && !(link.spec.sharedDeck?.some(([a,b])=>row.s>=a&&row.s<=b)&&cableSupportedSpanAt(route,row.s))&&[row.left, 0, row.right].every(o => {
        const x = row.x + row.nx * o * .8, z = row.z + row.nz * o * .8;
        if (highwayUnder(route, x, z, row)) return false;
        return !others(x, z, 1.2, row.s, row).some(h => h.y < row.y - 3);
      });
      let best: LinkRow | null = null;
      for (let k = first + 2; k < last - 1; k++) { const r = rows[k]!; if (Math.abs(r.u - want) < PIER_SPACING_M / 2 && (!best || Math.abs(r.u - want) < Math.abs(best.u - want)) && clear(r)) best = r; }
      if (!best || !(mine(rows.indexOf(best)))) continue;
      const row = best, tx = -row.nz, tz = row.nx, half = (row.right - row.left) / 2, mid = (row.left + row.right) / 2;
      const foot = Math.min(...[-1, 0, 1].map(s => groundAt(row.x + row.nx * (mid + s * half * .7), row.z + row.nz * (mid + s * half * .7)) ?? row.y - 8)) - .6;
      if (row.y - deck - foot < LINK_CLEARANCE_M * .4) continue;
      const box = (o0: number, o1: number, t: number, y0: number, y1: number) => { const c: P3[] = []; for (const y of [y0, y1]) for (const [o, d] of [[o0, -t], [o1, -t], [o1, t], [o0, t]] as const) c.push([row.x + row.nx * o + tx * d, y, row.z + row.nz * o + tz * d]); structure.box(c); };
      const under = row.y - deck; box(mid - half * .9, mid + half * .9, .6, under - 1.1, under + .02);
      for (const o of half > 5 ? [mid - half * .6, mid + half * .6] : [mid]) box(o - .55, o + .55, .55, foot, under - 1.08);
    }
  }
  beams.done();
}
/** Whether the highway's lanes or verges lie well under a point of a higher road; its median, where a pier may stand, does not count. */
/** Whether a point lies on the highway's own pavement or verge, at its height. */
function onHighway(route: WorldRoute, x: number, y: number, z: number, near: number): boolean {
  let s = near;
  for (let i = 0; i < 2; i++) { const f = frameAt(route, s); s = Math.max(0, Math.min(route.length, s + (x - f.x) * f.tx + (z - f.z) * f.tz)); }
  const f = frameAt(route, s), lateral = (x - f.x) * f.nx + (z - f.z) * f.nz, r = highwaySide(route, s, 1), l = highwaySide(route, s, -1);
  return lateral < r.verge + PARAPET_WIDTH_M && lateral > l.verge - PARAPET_WIDTH_M && Math.abs((lateral > 0 ? r : l).height - y) < 1.5;
}
function highwayUnder(route: WorldRoute, x: number, z: number, row: LinkRow): boolean {
  const f = frameAt(route, row.s), d = (x - f.x) * f.nx + (z - f.z) * f.nz, r = highwaySide(route, row.s, 1), l = highwaySide(route, row.s, -1);
  const median = route.hasOppositeCarriageway(row.s) && Math.abs(d - medianMiddle(route, row.s)) < .6;
  return d < r.verge + .6 && d > l.verge - .6 && !median && f.y < row.y - 3;
}
function medianMiddle(route: WorldRoute, s: number): number { return (highwaySide(route, s, 1).verge + highwaySide(route, s, -1).verge) / 2; }

/** Two rows far enough round a tight turn that a straight line between them shows as a corner. */
const bends = (a: LinkRow, b: LinkRow) => !a.beside && !b.beside && Math.abs(a.nx * b.nz - a.nz * b.nx) > .1;
/** How far a curve that leaves one row and reaches the next along the road stands off the straight between them. */
function bulge(p: P3, q: P3, a: LinkRow, b: LinkRow, t: number): [number, number] {
  const dx = q[0] - p[0], dz = q[2] - p[2], l = flatM(dx, dz), out = t * (1 - t) * (1 - t), into = -t * t * (1 - t);
  return [out * (-a.nz * l - dx) + into * (-b.nz * l - dx), out * (a.nx * l - dz) + into * (b.nx * l - dz)];
}

function paintLink(route:WorldRoute,link: LinkPlan, mine: (i: number) => boolean, anchor: Readonly<{ x: number; y: number; z: number }>, out: InterchangePaint[]): void {
  const rows = link.rows, { kind, lanes, oneway, laneBands } = link.spec;
  if (kind === 'rail' || kind === 'path' || link.spec.plain) return;
  /** A line at an offset per row, broken where `show` is false; `dash` gives [paint, period] in metres along the link. */
  const line = (colour: InterchangePaint['colour'], offset: (r: LinkRow) => number, show: (r: LinkRow) => boolean, half = EDGE_HALF_M, dash?: readonly [number, number]) => {
    let run: InterchangePaint['rows'] = [];
    const flush = () => { if (run.length > 1) out.push({ colour, rows: run }); run = []; };
    const put = (a: LinkRow, b: LinkRow, u: number) => {
      const t = (u - a.u) / Math.max(1e-6, b.u - a.u), at = (d: number): P3 => { const p = linkPoint(a, offset(a) + d, PAINT_LIFT_M), q = linkPoint(b, offset(b) + d, PAINT_LIFT_M); const e = bends(a, b) ? bulge(p, q, a, b, t) : [0, 0]; return [p[0] + (q[0] - p[0]) * t + e[0]! - anchor.x, p[1] + (q[1] - p[1]) * t - anchor.y, p[2] + (q[2] - p[2]) * t + e[1]! - anchor.z]; };
      run.push({ left: at(-half), right: at(half), v: u });
    };
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1]!, b = rows[i]!;
      const covered=(r:LinkRow)=>!r.beside&&onHighway(route,r.x+r.nx*offset(r),r.y+r.tilt*offset(r),r.z+r.nz*offset(r),r.s);
      if (covered(a)||covered(b)||!mine(i) || !show(a) || !show(b)) { flush(); continue; }
      if (!dash) { if (!run.length) put(a, b, a.u); if (bends(a, b)) for (const t of [.25, .5, .75]) put(a, b, a.u + (b.u - a.u) * t); put(a, b, b.u); continue; }
      for (let k = Math.floor(a.u / dash[1]); k * dash[1] < b.u; k++) {
        const from = Math.max(a.u, k * dash[1]), to = Math.min(b.u, k * dash[1] + dash[0]);
        if (to - from < .05) continue;
        if (from > a.u + 1e-6) flush();
        if (!run.length) put(a, b, from);
        put(a, b, to);
        if (to < b.u - 1e-6) flush();
      }
    }
    flush();
  };
  if(link.spec.meets&&!oneway&&rows.length>=2){
    const start=link.spec.meets==='start',k=start?1:rows.length-1;
    const r=rows[start?k:k-1],dir=start?-1:1;
    if(mine(k)&&!r.bridge&&r.laneRight-r.laneLeft>3){
      const point=(d:number,t:number):P3=>{
        const p=linkPoint(r,d,PAINT_LIFT_M);
        return [p[0]-anchor.x+r.nz*t,p[1]-anchor.y,p[2]-anchor.z-r.nx*t];
      };
      const outer=start?r.laneLeft+.18:r.laneRight-.18;
      out.push({colour:'white',rows:[-.18,.18].map(t=>({left:point(dir*.2,t),right:point(outer,t),v:t+.18}))});
    }
  }
  const seen = (r: LinkRow) => !r.hideAll;
  // Outside edge, on the right of travel.
  line('white', r => r.laneRight, r => seen(r) && !r.hideRight);
  if (oneway) {
    // Beside the through lanes the inside line is the highway's: dotted along the taper and the
    // lane, then an exit's solid gore, and the ramp's own yellow left edge from the nose. A merge
    // is dotted all the way, from the nose to the end of its taper, with nothing solid.
    for (const end of [link.leaves, link.joins]) if (end) {
      const away = Math.sign(end.goreM - end.taperM) || 1, past = (r: LinkRow, m: number) => (r.s - m) * away;
      line('white', () => 0, r => r.beside && past(r, end.taperM) >= 0 && past(r, end === link.joins ? end.noseM : end.goreM) <= 0, .1, [DASH_M, DOTTED_PERIOD_M]);
      if (end === link.joins) continue;
      line('white', r => r.median ? r.laneRight : r.laneLeft, r => r.beside && past(r, end.goreM) >= -.1, .1);
      gore(link, end, mine, anchor, out);
    }
    line('yellow', r => r.laneLeft, r => seen(r) && !r.hideLeft && (!r.beside || !!r.median));
    for (let k = 1; k < Math.max(lanes,...(laneBands??[]).map(b=>b[2])); k++) line('white', r => r.laneLeft + LINK_LANE_M * k, r => seen(r) && r.laneRight - r.laneLeft > (laneBands?LINK_LANE_M*k+2.9:LINK_LANE_M * lanes - .3), .05, [DASH_M, DASH_PERIOD_M]);
  } else {
    line('white', r => r.laneLeft, r => seen(r) && !r.hideLeft);
    const mid = lanes % 2 ? LINK_LANE_M / 2 : 0;
    for (const o of [-.12, .12]) line('yellow', () => mid + o, seen, .05);
    for (let k = 1; k < Math.ceil(lanes / 2); k++) for (const o of [mid + LINK_LANE_M * k, mid - LINK_LANE_M * k]) if (Math.abs(o) < lanes * LINK_LANE_M / 2 - 1) line('white', () => o, seen, .05, [DASH_M, DASH_PERIOD_M]);
  }
}

/** Diagonal stripes in the painted gore, every 9 m, between the edge line and the ramp lane. */
function gore(link: LinkPlan, end: { goreM: number; noseM: number; taperM: number }, mine: (i: number) => boolean, anchor: Readonly<{ x: number; y: number; z: number }>, out: InterchangePaint[]): void {
  const rows = link.rows, away = Math.sign(end.goreM - end.taperM) || 1;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1]!, b = rows[i]!, m = Math.floor(Math.abs(b.s - end.goreM) / 9);
    if (!mine(i) || !a.beside || !b.beside || (a.s - end.goreM) * away < 0 || (b.s - end.goreM) * away < 0 || Math.min(a.median ? -a.laneRight : a.laneLeft, b.median ? -b.laneRight : b.laneLeft) < 1 || m === Math.floor(Math.abs(a.s - end.goreM) / 9)) continue;
    const p = linkPoint(a, a.median ? -.3 : .3, PAINT_LIFT_M), q = linkPoint(b, b.median ? b.laneRight + .3 : b.laneLeft - .3, PAINT_LIFT_M), dx = q[0] - p[0], dz = q[2] - p[2], l = flatM(dx, dz) || 1, nx = dz / l * .2, nz = -dx / l * .2;
    const at = (c: P3, s: number): P3 => [c[0] + nx * s - anchor.x, c[1] - anchor.y, c[2] + nz * s - anchor.z];
    out.push({ colour: 'white', rows: [{ left: at(p, -1), right: at(p, 1), v: 0 }, { left: at(q, -1), right: at(q, 1), v: l }] });
    if(out.length<256){
      const tip=linkPoint(b,b.median?-.3:.3,PAINT_LIFT_M);
      const centre:P3=[(p[0]+tip[0])/2,(p[1]+tip[1])/2,(p[2]+tip[2])/2];
      const far=linkPoint(a,a.median?a.laneRight+.3:a.laneLeft-.3,PAINT_LIFT_M);
      out.pop();
      for(const point of [far,q])out.push({colour:"white",rows:[{left:at(point,-1),right:at(point,1),v:0},{left:at(centre,-1),right:at(centre,1),v:l/2}]});
    }
  }
}

export function laneCuts(row:Pick<LinkRow,'left'|'laneLeft'|'laneRight'|'right'>,lanes:number,variable=false){
  const cuts=[row.left],n=Math.max(1,lanes);
  for(let k=0;k<=n;k++){
    const o=variable?Math.min(row.laneRight,k===n?row.laneRight:row.laneLeft+k*LINK_LANE_M):row.laneLeft+(row.laneRight-row.laneLeft)*k/n;
    cuts.push(Math.max(cuts[k],Math.min(row.right,o)));
  }
  cuts.push(row.right);
  return cuts;
}
// One metre pedestrian gaps. Never plant a post in a shared vehicle surface.
export function pathPosts(width:number){
  const n=Math.max(1,Math.ceil(width/1.35)-1);
  return Array.from({length:n},(_,i)=>width*(i+1)/(n+1));
}
function guardPath(route:WorldRoute,link:LinkPlan,mine:(i:number)=>boolean,out:MeshBuilder){
  const rows=link.rows;
  const free=rows.map(r=>!r.hideAll&&[r.left,(r.left+r.right)/2,r.right].every(o=>{
    const [x,y,z]=linkPoint(r,o);
    return !onHighway(route,x,y,z,r.s)&&!linkPavementAt(route,x,z,r.s,.65)
      .some(h=>h.plan!==link&&h.plan.spec.kind!=='path'&&Math.abs(h.y-y)<2);
  }));
  rows.forEach((r,i)=>{
    if(!free[i]||free[i-1]&&free[i+1]||!mine(Math.max(1,i)))return;
    for(const offset of pathPosts(r.right-r.left)){
      const [x,y,z]=linkPoint(r,r.left+offset);
      const rim=(h:number):P3[]=>[[-1,-1],[-1,1],[1,1],[1,-1]].map(([a,b])=>[x+a*.115,y+h,z+b*.115]);
      out.box([...rim(-.16),...rim(1.03)]);
    }
  });
}

function solidEnds(){return trials.ends==='b'||trials.ends==='c'||trials.ends==='d';}
