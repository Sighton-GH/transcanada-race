/**
 * The ground of one streamed tile: a single closed surface that runs under every road, ramp,
 * crossroad and bridge and out past the far land's hold-down, with no holes, overlaps or loose
 * sheets. It replaces a stack of separate pieces (the package's terrain strip, cut below the road;
 * skirts beside each road; approach fills; a filler grid just underneath), whose edges a driver
 * could see through, under and along.
 *
 * - Heights come from the natural land (natural-ground.ts) and from what each road asks of the
 *   ground beside it (ground-bodies.ts): cut below pavement and decks, filled up to it on
 *   embankments, with ditches, cut and fill slopes between.
 * - The surface is a quadtree of square cells on a grid fixed to the section's frame: 4 m cells at
 *   pavement edges, coarser away from them. A cell's size depends only on where it lies, and a
 *   cell whose neighbour is finer carries the neighbour's corners on its edge, so there is never
 *   a crack between cells of different size.
 * - Each cell belongs to the tile whose stretch of road it lies nearest, so neighbouring tiles
 *   meet along shared cell edges. A tile prepared beside one that already stands takes that
 *   tile's heights along the edge and eases onto them (`border`).
 * - Cells nearer to a stretch of road whose tile is not loaded beside this one (where the road
 *   doubles back) are drawn by this tile too, a little lower than the other tile's own.
 * - Beyond Banff the land is shaped to the lakes, rivers and the sea beside the road before the road
 *   is laid on (section-water.ts), with finer cells along the shore.
 * - Tunnel portals stand in the ground: it is cut out exactly along their box.
 */
import { MEDIAN_VERGE_M, openingSection, UNDIVIDED_VERGE_M } from './carriageway';
import { medianAt, oppositeAt } from './medians';
import { corridorRow, routeUndivided, sectionShare, type CorridorRow, type CorridorRowInput, DECK_DEPTH_M as BRIDGE_DECK_M } from './corridor-grading';
import { BOX, CAP, COVER, DECK, type EdgePair, FLAT_END, FLAT_START, GroundBodies, SUPPORT } from './ground-bodies';
import { ABUTMENT_FILL_M, crossroadCentreY, CROSSROAD_CROWN, interchangePlans, rampPoint, rampRow, SHOULDER_SURFACE_RISE_M, type Vec } from './interchanges';
import { approachSurface, coveredSpans, overpassApproaches, overpassPlans, OVERPASS_EDGE_M, type OverpassApproach, twinPortalBoxes, twinTunnelCover } from './highway-structures';
import { MeshHeights, NaturalGround, type NaturalMesh } from './natural-ground';
import { STATION_FORECOURT_DEPTH_M, STATION_FORECOURT_HALF_LENGTH_M, stationsForRoute, stationSection } from './fuel-stations';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import type { WorldRoute } from './route';
import { sectionCorridor } from './section-registry';
import { shapeLand, shoreCellM, shoreSquareM, waterFieldFor, waterOverGround, WATER_TONES, type WaterMesh } from './section-water';
import { portalHalfWidth, PORTAL_BOX_M, PORTAL_MARGIN_M, PORTAL_TOP_M, TUNNEL_CROWN_M, tunnelSpans } from './tunnel-lining';

/** How far out from the road the ground reaches on sections with narrow packages (past the far land's 700 m hold-down). */
export const GROUND_REACH_M = 820;
/** The mountain sections' packages carry terrain up to the valley walls. */
export const WIDE_GROUND_REACH_M = 5000;
const WIDE_CORRIDOR = /^hwy1-(kamloops-salmon-arm|salmon-arm-revelstoke|revelstoke-golden|golden-banff)/;
/** The sections beyond Banff say how far theirs reaches. */
export const groundReachM = (routeId: string): number => WIDE_CORRIDOR.test(routeId) ? WIDE_GROUND_REACH_M : sectionCorridor(routeId)?.groundReachM ?? GROUND_REACH_M;

/** Grid unit: every vertex lies on a multiple of this in the section's frame. */
const UNIT_M = 2, ROOT = 128;
const STATION_M = 12, COARSE = 8;
/** The larger of two heights, with the crease between them rounded over `k` metres of difference. */
const roundedMax = (a: number, b: number, k: number) => Math.max(a, b) + (k > 0 && Math.abs(a - b) < k ? (k - Math.abs(a - b)) ** 2 / (4 * k) : 0);
/** Drop of cells drawn for a stretch of road whose own tile is not loaded beside this one. */
const SHARED_DROP_M = .6;
/** The same where another section's package goes on. */
const SECTION_JOIN_M = 70;
/** Beyond Banff the surveys of two sections differ by up to 40 m far from the road, and ease over up to this far. */
const WIDE_JOIN_M = 260;
/** There the sink under the other section's ground stops growing this far past the join: far out the cells are 80 m wide, and more would be a step of its own. */
const WIDE_SINK_M = 24;
/** From here out the cells are so wide that the nearest of the other section's ground can lie 80 m down a hillside: there the difference between the two surveys is eased, not the height. */
const FAR_CELLS_M = 600;
const sectionJoinM = (wide: boolean | undefined, roadM: number): number => wide ? Math.min(WIDE_JOIN_M, SECTION_JOIN_M + Math.max(0, roadM - 60) * .7) : SECTION_JOIN_M;
/** Distance over which a tile eases onto a standing neighbour's heights. */
const JOIN_M = 44;

/** Heights along the edges a tile shares with its neighbours, by grid vertex (section frame). */
export type GroundBorder = ReadonlyMap<number, number>;
/** What a prepared tile leaves for the tiles prepared beside it. */
export interface GroundNeighbour { route: WorldRoute; interval: readonly [number, number]; heights: MeshHeights; border: GroundBorder;
  /** The tile's whole drawn ground where it stands in the world, for the first tile of another section; `eastmostLon` as it was moved there (DriveFrame.mapFrom). */
  placed?: { positions: ArrayLike<number>; indices: ArrayLike<number>; anchor: Vec3; eastmostLon: number } }

export interface CorridorGroundInput extends Omit<CorridorRowInput, 'shoulder'> {
  /** The road's own shoulder strip as drawn (left/right vertex pairs, tile-anchored): the ground follows it. */
  shoulder: ArrayLike<number>;
  /** The package's terrain (tile-anchored). */
  natural: { positions: ArrayLike<number>; indices: ArrayLike<number> };
  coarse?: (x: number, z: number) => number | undefined;
  neighbours?: readonly GroundNeighbour[];
  /** Lowers grid vertices in place (tile-anchored) where rivers run. */
  carve?: (positions: Float32Array) => void;
  /** Final height of another section's ground beyond the join (section frame), where that is already there. */
  across?: { before?: (x: number, z: number) => number | undefined; after?: (x: number, z: number) => number | undefined };
  /** Pavement of the section beyond a join, in this section's frame: the ground keeps under it too. */
  roadsAcross?: ReadonlyArray<readonly EdgePair[]>;
  /** The section goes on under another package before / after this tile: overlap it a little. */
  joins?: { before?: boolean; after?: boolean;
    /** Beyond Banff: how far a place lies past the line the next section's ground starts at. Where the road turns at the
     * join that line parts from the end of this section's, and this tile's ground fills the wedge between them. */
    pastNext?: (x: number, z: number) => number;
    /** Beyond Banff: the ground eases onto the other section's over a longer way the further it is from the road. */
    wide?: boolean };
}
export interface CorridorGround {
  positions: Float32Array; indices: Uint32Array;
  border: Map<number, number>; heights: MeshHeights;
  /** Water over the ground's own cells, by look (sections beyond Banff). */
  water: WaterMesh[];
  /** Approach lengths of the overpasses this tile builds, as the ground was shaped for them. */
  approaches: Map<string, OverpassApproach>;
  stats: { cells: number; shared: number; raised: number; lowered: number; joined: number };
}

const vertexKey = (i: number, j: number) => (i + 1048576) * 2097152 + j + 1048576;
const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

interface Stations { x: Float64Array; y: Float64Array; z: Float64Array; count: number }
const stationCache = new WeakMap<WorldRoute, Stations>();
function stationsOf(route: WorldRoute): Stations {
  let s = stationCache.get(route);
  if (!s) {
    const count = Math.ceil(route.length / STATION_M) + 1;
    s = { x: new Float64Array(count), y: new Float64Array(count), z: new Float64Array(count), count };
    for (let k = 0; k < count; k++) { const p = route.sample(Math.min(route.length, k * STATION_M)); s.x[k] = p.x; s.y[k] = p.y; s.z[k] = p.z; }
    stationCache.set(route, s);
  }
  return s;
}

/** Nearest stretch of road to a point: signed chainage (beyond the route's ends too) and distance. */
class NearestRoad {
  private readonly coarse: number[] = [];
  chainage = 0; distance = Infinity; y = 0;
  constructor(private readonly s: Stations, private readonly length: number, box: readonly [number, number, number, number]) {
    for (let k = 0; k < s.count; k += COARSE) if (s.x[k]! > box[0] && s.x[k]! < box[1] && s.z[k]! > box[2] && s.z[k]! < box[3]) this.coarse.push(k);
  }
  /** Runs of chainage inside the box. */
  runs(): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (const k of this.coarse) { const last = out.at(-1), at = k * STATION_M; if (last && at - last[1] <= COARSE * STATION_M + 1) last[1] = at; else out.push([at, at]); }
    return out;
  }
  find(x: number, z: number): this {
    const s = this.s; let a = -1, b = -1, da = Infinity, db = Infinity;
    for (const k of this.coarse) {
      const dx = s.x[k]! - x, dz = s.z[k]! - z, d = dx * dx + dz * dz;
      if (d < da) { if (Math.abs(k - a) > COARSE) { b = a; db = da; } a = k; da = d; } else if (d < db && Math.abs(k - a) > COARSE) { b = k; db = d; }
    }
    this.distance = Infinity; this.chainage = 0;
    for (const at of [a, b]) {
      if (at < 0) continue;
      for (let k = Math.max(1, at - COARSE); k <= Math.min(s.count - 1, at + COARSE + 1); k++) {
        const ax = s.x[k - 1]!, az = s.z[k - 1]!, dx = s.x[k]! - ax, dz = s.z[k]! - az, l2 = dx * dx + dz * dz || 1, u = ((x - ax) * dx + (z - az) * dz) / l2, t = Math.max(0, Math.min(1, u));
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (d >= this.distance) continue;
        const from = (k - 1) * STATION_M, to = Math.min(this.length, k * STATION_M);
        this.distance = d; this.y = s.y[k - 1]! + (s.y[k]! - s.y[k - 1]!) * t;
        // Beyond the route's first and last station the chainage runs on, so its ends have an edge too.
        this.chainage = from + (to - from) * (k === 1 && u < 0 || k === s.count - 1 && u > 1 ? u : t);
      }
    }
    return this;
  }
}

const pair = (a: Vec, b: Vec): EdgePair => ({ lx: a[0], ly: a[1], lz: a[2], rx: b[0], ry: b[1], rz: b[2] });
const mix = (a: EdgePair, b: EdgePair, t: number): EdgePair => ({ lx: a.lx + (b.lx - a.lx) * t, ly: a.ly + (b.ly - a.ly) * t, lz: a.lz + (b.lz - a.lz) * t, rx: a.rx + (b.rx - a.rx) * t, ry: a.ry + (b.ry - a.ry) * t, rz: a.rz + (b.rz - a.rz) * t });

type Kind = 'road' | 'bridge' | 'tunnel';
/** The highway: both carriageways and the median as one formation, decks on bridges, cover over tunnels.
 * Across a natural median (sections beyond Banff) each carriageway is a formation of its own. */
function addHighway(bodies: GroundBodies, rows: readonly CorridorRow[], anchor: Vec3, tunnels: ReadonlyArray<readonly [number, number]>): void {
  interface Section { s: number; edges: EdgePair; median: EdgePair | null; sag: number; bridge: boolean; apart: { own: EdgePair; other: EdgePair } | null }
  const sections: Section[] = [];
  for (const row of rows) {
    const last = sections.at(-1), next = row.chainage;
    // Rows closer than the finest cells add nothing, unless a bridge starts or ends there.
    if (last && next - last.s < 4 && last.bridge === row.bridge && row !== rows.at(-1)) continue;
    const at = (d: number, y: number): Vec => [row.left[0] + row.outLeft[0] * d + anchor.x, y + anchor.y, row.left[2] + row.outLeft[1] * d + anchor.z], o = row.opposite;
    const right: Vec = [row.right[0] + anchor.x, row.right[1] + anchor.y, row.right[2] + anchor.z];
    sections.push({ s: next, bridge: row.bridge, edges: pair(o ? at(o.edge, o.edgeY) : at(0, row.left[1]), right),
      median: o && o.median.swaleDepthM > 0 ? pair(at(o.verge, o.innerY), at(0, row.left[1])) : null, sag: o?.median.swaleDepthM ?? 0,
      apart: o?.median.natural ? { own: pair(at(0, row.left[1]), right), other: pair(at(o.edge, o.edgeY), at(o.verge, o.innerY)) } : null });
  }
  const kindAt = (s: number): Kind => tunnels.some(([a, b]) => s > a && s < b) ? 'tunnel' : 'road';
  let chain: EdgePair[] = [], other: EdgePair[] = [], kind: Kind | null = null, flatStart = false, apart = false;
  const flush = (flatEnd: boolean) => {
    for (const rows of [chain, other]) {
      if (rows.length > 1 && kind === 'road') bodies.chain(rows, SUPPORT | CAP | (flatStart ? FLAT_START : 0) | (flatEnd ? FLAT_END : 0));
      if (rows.length > 1 && kind === 'bridge') bodies.chain(rows, DECK, BRIDGE_DECK_M + .6);
    }
    chain = []; other = [];
  };
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1]!, b = sections[i]!;
    if (b.s - a.s > 40) { flush(false); kind = null; continue; }
    // Cut the stretch at tunnel portals; the road runs on PORTAL_ROAD_M into the tunnel on its own level.
    const cuts = [a.s, ...tunnels.flatMap(([p, q]) => [p + PORTAL_ROAD_M, q - PORTAL_ROAD_M]).filter(s => s > a.s && s < b.s).sort((x, y) => x - y), b.s];
    for (let k = 1; k < cuts.length; k++) {
      const s0 = cuts[k - 1]!, s1 = cuts[k]!, mid = (s0 + s1) / 2, inside = tunnels.some(([p, q]) => mid > p + PORTAL_ROAD_M && mid < q - PORTAL_ROAD_M);
      const now: Kind = inside ? 'tunnel' : a.bridge || b.bridge ? 'bridge' : 'road', t0 = (s0 - a.s) / (b.s - a.s), t1 = (s1 - a.s) / (b.s - a.s);
      const two = a.apart && b.apart ? [a.apart, b.apart] as const : null, from = two ? two[0].own : a.edges, to = two ? two[1].own : b.edges, p0 = mix(from, to, t0), p1 = mix(from, to, t1);
      if (now !== kind || !!two !== apart) { flush(now === 'tunnel'); flatStart = kind === 'tunnel'; kind = now; apart = !!two; chain = [p0]; if (two) other = [mix(two[0].other, two[1].other, t0)]; }
      chain.push(p1);
      if (two) other.push(mix(two[0].other, two[1].other, t1));
    }
    if (a.median && b.median && !(a.apart && b.apart) && !a.bridge && !b.bridge && kindAt((a.s + b.s) / 2) === 'road') bodies.chain([a.median, b.median], SUPPORT | CAP | FLAT_START | FLAT_END, Math.min(a.sag, b.sag) + .02);
  }
  flush(false);
}
/** The road keeps its own level this far into a tunnel, so no cell slopes across the portal. */
const PORTAL_ROAD_M = 3;

type Vec3 = Readonly<{ x: number; y: number; z: number }>;
/** A portal's box, cut out of the ground: origin on the road at the portal, direction into the tunnel, right-hand side. */
export interface PortalBox { x: number; z: number; ix: number; iz: number; rx: number; rz: number; left: number; right: number; depth: number; roadY: number; topY: number }

/** Portal boxes of the lined two-way tunnels. */
export function linedPortalBoxes(route: WorldRoute): Array<PortalBox & { chainage: number }> {
  return tunnelSpans(route).flatMap(([from, to]) => [[from, 1], [to, -1]].map(([s, into]) => {
    const p = route.sample(s!), half = portalHalfWidth(p.width), sin = Math.sin(p.heading) * into!, cos = Math.cos(p.heading) * into!;
    return { chainage: s!, x: p.x, z: p.z, ix: sin, iz: cos, rx: Math.cos(p.heading), rz: -Math.sin(p.heading), left: .05 - half, right: half - .05, depth: PORTAL_BOX_M, roadY: p.y + SHOULDER_SURFACE_RISE_M, topY: p.y + SHOULDER_SURFACE_RISE_M + PORTAL_TOP_M };
  }));
}

/** Interchange ramps and crossroads near the tile. */
function addInterchanges(all: readonly GroundBodies[], route: WorldRoute, near: (x: number, z: number, reach: number) => boolean): void {
  const chain = (rows: readonly EdgePair[], flags: number, drop = 0) => { for (const bodies of all) bodies.chain(rows, flags, drop); };
  for (const plan of interchangePlans(route)) {
    const x = plan.crossroad;
    if (!near(x.ox, x.oz, 1200)) continue;
    for (const ramp of plan.ramps) {
      const rows: EdgePair[] = [];
      for (let q = ramp.qStart; ; q = Math.min(ramp.qLast, q + 6)) {
        const row = rampRow(route, ramp, q, q < ramp.qNose);
        if (row.outside - row.inside > .3) rows.push(pair(rampPoint(row, row.inside), rampPoint(row, row.outside)));
        if (q >= ramp.qLast) break;
      }
      chain(rows, SUPPORT | CAP);
    }
    const at = (r: number, o: number, y: number): Vec => [x.ox + x.nx * r + x.tx * o, y, x.oz + x.nz * r + x.tz * o], h = x.halfPavedM;
    const strip = (from: number, to: number): EdgePair[] => {
      const rows: EdgePair[] = [], steps = Math.max(1, Math.ceil((to - from) / 6));
      for (let k = 0; k <= steps; k++) { const r = from + (to - from) * k / steps, y = crossroadCentreY(plan, r) - CROSSROAD_CROWN * h; rows.push(pair(at(r, -h, y), at(r, h, y))); }
      return rows;
    };
    // The fills stop behind the abutments, which hold them; ground under the deck stays well below it.
    chain(strip(x.endLeft, x.abutmentLeft - ABUTMENT_FILL_M), SUPPORT | CAP);
    chain(strip(x.abutmentRight + ABUTMENT_FILL_M, x.endRight), SUPPORT | CAP);
    chain([pair(at(x.abutmentLeft, -h, x.undersideY), at(x.abutmentLeft, h, x.undersideY)), pair(at(x.abutmentRight, -h, x.undersideY), at(x.abutmentRight, h, x.undersideY))], DECK | FLAT_START | FLAT_END, .8);
  }
}

/** The other section's road between two of its chainages, for `roadsAcross`; `move` is where a point of it ends up in its own frame.
 * Where its median there is natural ground, `apart` picks one of its two carriageways. */
export function roadAcross(route: WorldRoute, from: number, to: number, toOwn: { point(p: Vec3): { x: number; y: number; z: number } }, move: (p: Vec3, chainage: number, lateral: number, heading: number) => Vec3 = p => p, apart?: 'own' | 'other'): EdgePair[] {
  const rows: EdgePair[] = [], share = sectionShare(route, routeUndivided(route));
  for (let k = 0; k <= 10; k++) {
    const s = from + (to - from) * k / 10, p = route.sample(s), c = openingSection(p.width, share(s)), left = route.hasOppositeCarriageway(s) ? oppositeAt(route, s, p.width).vergeOuterM : c.vergeLeftM;
    const o = apart && route.hasOppositeCarriageway(s) ? oppositeAt(route, s, p.width) : null;
    const [l, r] = (o ? apart === 'own' ? [c.vergeLeftM, c.vergeRightM] : [o.vergeOuterM, o.pavedInnerM + MEDIAN_VERGE_M] : [left, c.vergeRightM]).map(d => toOwn.point(move({ x: p.x + Math.cos(p.heading) * d, y: p.y, z: p.z - Math.sin(p.heading) * d }, s, d, p.heading))) as [Vec3, Vec3];
    rows.push(pair([l.x, l.y, l.z], [r.x, r.y, r.z]));
  }
  return rows;
}

/** All of the other section's road for `roadsAcross`: one formation, or one for each carriageway across a natural median. */
export function roadsAcrossAt(route: WorldRoute, from: number, to: number, toOwn: Parameters<typeof roadAcross>[3], move?: Parameters<typeof roadAcross>[4]): EdgePair[][] {
  const natural = medianAt(route.id, (from + to) / 2).natural && route.hasOppositeCarriageway((from + to) / 2);
  return natural ? [roadAcross(route, from, to, toOwn, move, 'own'), roadAcross(route, from, to, toOwn, move, 'other')] : [roadAcross(route, from, to, toOwn, move)];
}

/**
 * Heights of another section's ground in this section's frame, for `across`. `bend` is the move
 * this tile's own surfaces get after they are made (the start of a section is bent onto the end
 * of the one before it), so the heights are those the ground has to have before it. `within`
 * leaves out what the other section draws past its own end; it is asked with the place as bent and as given.
 */
export function groundAcross(placed: Omit<NonNullable<GroundNeighbour['placed']>, 'eastmostLon'>, toOwn: { point(p: Vec3): { x: number; y: number; z: number } }, within: (x: number, z: number, fromX: number, fromZ: number) => boolean, bend: (x: number, z: number) => Vec3 | undefined = () => undefined): (x: number, z: number) => number | undefined {
  const positions = new Float64Array(placed.positions.length), a = placed.anchor, origin = toOwn.point(a);
  for (let i = 0; i < positions.length; i += 3) { const p = toOwn.point({ x: placed.positions[i]! + a.x, y: placed.positions[i + 1]! + a.y, z: placed.positions[i + 2]! + a.z }); positions[i] = p.x - origin.x; positions[i + 1] = p.y - origin.y; positions[i + 2] = p.z - origin.z; }
  const heights = new MeshHeights({ positions, indices: placed.indices, anchor: origin });
  return (x, z) => { const d = bend(x, z), px = x + (d?.x ?? 0), pz = z + (d?.z ?? 0), y = heights.at(px, pz); return y === undefined || !within(px, pz, x, z) ? undefined : y - (d?.y ?? 0); };
}

/** The ground surface of a tile. A generator, so the browser can draw frames while it is built. */
export function* corridorGroundSteps(input: CorridorGroundInput): Generator<void, CorridorGround> {
  const { route, anchor } = input, [start, end] = input.interval, reach = groundReachM(route.id), stations = stationsOf(route);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let k = Math.floor(start / STATION_M); k <= Math.min(stations.count - 1, Math.ceil(end / STATION_M)); k++) { x0 = Math.min(x0, stations.x[k]!); x1 = Math.max(x1, stations.x[k]!); z0 = Math.min(z0, stations.z[k]!); z1 = Math.max(z1, stations.z[k]!); }
  const pad = 2 * reach + 600, road = new NearestRoad(stations, route.length, [x0 - pad, x1 + pad, z0 - pad, z1 + pad]);
  const naturalMesh: NaturalMesh = { ...input.natural, anchor }, own = new MeshHeights(naturalMesh);
  const neighbours = (input.neighbours ?? []).filter(n => n.route === route);
  const natural = new NaturalGround(own, naturalMesh, neighbours.map(n => n.heights), input.coarse);
  yield;

  // ---- What the roads ask of the ground --------------------------------------------------------
  // `layout` is made from the route alone, so neighbouring tiles divide the ground alike; `bodies` follows the pavement as drawn.
  const bodies = new GroundBodies(), layout = new GroundBodies(), plain: CorridorRow[] = [], rows: CorridorRow[] = [], sp = input.shoulder, covered = coveredSpans(route), lined = tunnelSpans(route), openTunnels = [...covered, ...(input.undivided ? lined : [])];
  for (let i = 0; i + 5 < sp.length; i += 6) {
    const row = corridorRow(input, [sp[i]!, sp[i + 1]!, sp[i + 2]!], [sp[i + 3]!, sp[i + 4]!, sp[i + 5]!]);
    if (row.chainage > start - 1e-3 && row.chainage < end + 1e-3) rows.push(row);
  }
  yield;
  // Other stretches of the road near this tile, from the route itself.
  const near = GROUND_REACH_M + 200;
  const share = sectionShare(route, input.undivided);
  for (const [from, to] of new NearestRoad(stations, route.length, [x0 - near, x1 + near, z0 - near, z1 + near]).runs()) {
    for (let s = from - COARSE * STATION_M; s <= to + COARSE * STATION_M; s += STATION_M) {
      if (s < 0 || s > route.length) continue;
      const p = route.sample(s), c = openingSection(p.width, share(s)), cos = Math.cos(p.heading), sin = Math.sin(p.heading), y = p.y + SHOULDER_SURFACE_RISE_M - anchor.y;
      const row = corridorRow(input, [p.x + cos * c.vergeLeftM - anchor.x, y, p.z - sin * c.vergeLeftM - anchor.z], [p.x + cos * c.vergeRightM - anchor.x, y, p.z - sin * c.vergeRightM - anchor.z], { chainage: s, sample: p });
      plain.push(row);
      if (s < start - 1e-3 || s > end + 1e-3) rows.push(row);
    }
  }
  rows.sort((a, b) => a.chainage - b.chainage);
  addHighway(bodies, rows, anchor, openTunnels);
  addHighway(layout, plain, anchor, openTunnels);
  for (const road of input.roadsAcross ?? []) for (const set of [bodies, layout]) set.chain(road, SUPPORT | CAP);
  yield;
  const nearTile = (x: number, z: number, d: number) => x > x0 - d && x < x1 + d && z > z0 - d && z < z1 + d;
  addInterchanges([bodies, layout], route, nearTile);
  // Beyond Banff the land is cut back for a fuel stop as it is for the road: its forecourt stands at the road's height.
  if (route.data.corridor) for (const { chainageM } of stationsForRoute(route.id)) {
    const half = STATION_FORECOURT_HALF_LENGTH_M + 1, forecourt: EdgePair[] = [];
    if (chainageM - half < 0 || chainageM + half > route.length || !nearTile(route.sample(chainageM).x, route.sample(chainageM).z, 400)) continue;
    const { vergeRightM } = stationSection(route.twoWayAt(chainageM))(route.sample(chainageM).width);
    for (let k = -half; k <= half; k += STATION_M / 2) {
      const p = route.sample(chainageM + k), cos = Math.cos(p.heading), sin = Math.sin(p.heading), y = p.y + ROAD_SURFACE_RISE_M, at = (d: number): Vec => [p.x + cos * d, y, p.z - sin * d];
      forecourt.push(pair(at(vergeRightM), at(vergeRightM + STATION_FORECOURT_DEPTH_M + 1)));
    }
    bodies.chain(forecourt, CAP); layout.chain(forecourt, SUPPORT);
  }
  const naturalAt = (x: number, z: number) => natural.at(x, z)?.height;
  const approaches = new Map<string, OverpassApproach>(), plans = overpassPlans(route).filter(p => nearTile(p.ox, p.oz, 700));
  for (const plan of plans) {
    const approach = overpassApproaches(plan, naturalAt);
    if (plan.spec.chainageM >= start && plan.spec.chainageM < end) approaches.set(plan.spec.id, approach);
    // In strips across the deck, each with its own (skewed) end behind the abutment.
    const w1 = plan.half + OVERPASS_EDGE_M, strips = Math.max(1, Math.round(2 * w1 / 4)), shear = plan.cos / plan.sin;
    for (let k = 0; k < strips; k++) {
      const wa = -w1 + 2 * w1 * k / strips, wb = -w1 + 2 * w1 * (k + 1) / strips, mid = (wa + wb) / 2 * shear;
      const at = (r: number, y: number): EdgePair => { const q = r + mid, point = (w: number): Vec => [plan.ox + plan.ux * q + plan.vx * w, y, plan.oz + plan.uz * q + plan.vz * w]; return pair(point(wa), point(wb)); };
      const strip = (from: number, to: number) => { const n = Math.max(1, Math.ceil(Math.abs(to - from) / 8)); return Array.from({ length: n + 1 }, (_, i) => { const r = from + (to - from) * i / n; return at(r, approachSurface(plan, r) - .05); }); };
      if (approach.before > ABUTMENT_FILL_M + 1) bodies.chain(strip(plan.r0 - approach.before, plan.r0 - ABUTMENT_FILL_M), SUPPORT | CAP);
      if (approach.after > ABUTMENT_FILL_M + 1) bodies.chain(strip(plan.r1 + ABUTMENT_FILL_M, plan.r1 + approach.after), SUPPORT | CAP);
      layout.chain(strip(plan.r0 - 150, plan.r0 - ABUTMENT_FILL_M), SUPPORT);
      layout.chain(strip(plan.r1 + ABUTMENT_FILL_M, plan.r1 + 150), SUPPORT);
      bodies.chain([at(plan.r0, plan.undersideY), at(plan.r1, plan.undersideY)], DECK | FLAT_START | FLAT_END, .8);
    }
  }
  /** Earth over a tunnel; it falls away in front of the portals too, as far as the road's own cut lets it. */
  const addCover = (rows: readonly EdgePair[]) => { bodies.chain(rows, COVER); layout.chain(rows, SUPPORT | FLAT_START | FLAT_END); };
  // Tunnels: earth over the roof, and the hillside held off the portal boxes.
  const boxes: PortalBox[] = [];
  for (const [from, to] of covered) if (to > start - 900 && from < end + 900) addCover(twinTunnelCover(route, from + PORTAL_ROAD_M, to - PORTAL_ROAD_M));
  boxes.push(...twinPortalBoxes(route).filter(b => nearTile(b.x, b.z, near)));
  if (input.undivided) {
    for (const [from, to] of lined) {
      if (to < start - 900 || from > end + 900 || to - from < 2 * PORTAL_ROAD_M + 1) continue;
      const cover: EdgePair[] = [], steps = Math.max(1, Math.ceil((to - from - 2 * PORTAL_ROAD_M) / STATION_M));
      for (let k = 0; k <= steps; k++) {
        const p = route.sample(from + PORTAL_ROAD_M + (to - from - 2 * PORTAL_ROAD_M) * k / steps), half = portalHalfWidth(p.width), y = p.y + TUNNEL_CROWN_M + .9, cos = Math.cos(p.heading), sin = Math.sin(p.heading);
        cover.push(pair([p.x - cos * half, y, p.z + sin * half], [p.x + cos * half, y, p.z - sin * half]));
      }
      addCover(cover);
    }
    for (const box of linedPortalBoxes(route)) {
      if (!nearTile(box.x, box.z, near)) continue;
      // This tile's own portals stand on its road as drawn.
      const row = rows.find(r => r.chainage >= start && r.chainage <= end && Math.abs(r.chainage - box.chainage) < .5);
      if (row) {
        const half = Math.hypot(row.right[0] - row.left[0], row.right[2] - row.left[2]) / 2 - UNDIVIDED_VERGE_M + PORTAL_MARGIN_M - .05, sign = Math.sign(box.ix * -row.outRight[1] + box.iz * row.outRight[0]) || 1;
        Object.assign(box, { x: (row.left[0] + row.right[0]) / 2 + anchor.x, z: (row.left[2] + row.right[2]) / 2 + anchor.z, rx: row.outRight[0], rz: row.outRight[1], ix: -row.outRight[1] * sign, iz: row.outRight[0] * sign, left: -half, right: half });
      }
      boxes.push(box);
    }
  }
  for (const b of boxes) {
    const at = (d: number): EdgePair => ({ lx: b.x + b.ix * d + b.rx * b.left, lz: b.z + b.iz * d + b.rz * b.left, rx: b.x + b.ix * d + b.rx * b.right, rz: b.z + b.iz * d + b.rz * b.right, ly: b.topY - .3, ry: b.topY - .3 });
    for (const set of [bodies, layout]) set.chain([at(0), at(b.depth)], BOX | FLAT_START);
  }
  yield;

  // ---- Cells -----------------------------------------------------------------------------------
  /** Largest cell allowed at a distance from the nearest pavement edge. */
  const allowed = (d: number) => d < 4 ? 2 : d < 24 ? 4 : d < 90 ? 8 : d < 300 ? 16 : d < 900 ? 32 : d < 2200 ? 64 : 128;
  const water = waterFieldFor(route.id);
  const nodeKey = (i: number, j: number, s: number) => vertexKey(i, j) * 8 + Math.log2(s);
  const splits = new Map<number, boolean>();
  const split = (i: number, j: number, s: number): boolean => {
    if (s === 1) return false;
    const k = nodeKey(i, j, s), known = splits.get(k); if (known !== undefined) return known;
    const half = s * UNIT_M / 2, cx = i * UNIT_M + half, cz = j * UNIT_M + half, r = layout.at(cx, cz), diagonal = half * 1.42;
    let max = allowed(Math.max(0, (r.edge <= 64 ? r.edge : Math.max(64, road.find(cx, cz).distance - 20)) - diagonal));
    if (r.box - diagonal < 12) max = 1;
    if (water && max * UNIT_M > 8) {
      const d = Math.max(0, road.find(cx, cz).distance - diagonal), finest = shoreCellM(d) / UNIT_M;
      if (finest < max && water.shoreIn(cx, cz, 2 * half + shoreSquareM(d))) max = finest;
    }
    const result = s > max;
    splits.set(k, result);
    return result;
  };
  /** Whether a cell position is itself divided (all cells above it divided too). */
  const divided = (i: number, j: number, s: number): boolean => {
    if (s === ROOT) return split(i, j, s);
    const p = s * 2;
    return divided(Math.floor(i / p) * p, Math.floor(j / p) * p, p) && split(i, j, s);
  };
  // 0: another tile's, 1: ours, 2: drawn here too because its own tile may not be loaded.
  const owners = new Map<number, 0 | 1 | 2>();
  const joins = input.joins ?? {}, routeStart = start <= 1e-6, routeEnd = end >= route.length - 1e-3;
  const ownerOf = (i: number, j: number, s: number): 0 | 1 | 2 => {
    const k = nodeKey(i, j, s), known = owners.get(k); if (known !== undefined) return known;
    const half = s * UNIT_M / 2, x = i * UNIT_M + half, z = j * UNIT_M + half; road.find(x, z);
    let owner: 0 | 1 | 2 = 0;
    const c = road.chainage, over = half * 2 + 8;
    if (road.distance <= reach) {
      // An overpass and its approaches belong to the tile that builds them.
      const plan = plans.find(p => { const w = (x - p.ox) * p.vx + (z - p.oz) * p.vz, r = (x - p.ox) * p.ux + (z - p.oz) * p.uz - w * p.cos / p.sin; return Math.abs(w) < p.half + 12 && r > p.r0 - 150 && r < p.r1 + 150; });
      if (plan) owner = plan.spec.chainageM >= start && plan.spec.chainageM < end ? 1 : 0;
      else if (c >= start && c < end) owner = 1;
      else if (c < start) owner = routeStart ? (start - c < (joins.before ? over : 400) ? 1 : 0) : joins.before && start - c < over ? 1 : 0;
      else owner = routeEnd ? (c - end < (joins.after ? over : 400) ? 1 : 0) : joins.after && c - end < over ? 1 : 0;
      if (!owner && c >= end && joins.pastNext && joins.pastNext(x, z) < over) owner = 1;
      if (!owner && !plan && (c < start - 2600 || c > end + 2600) && ownDistance(x, z) < GROUND_REACH_M && own.at(x, z) !== undefined) owner = 2;
    }
    owners.set(k, owner);
    return owner;
  };
  const firstStation = Math.max(0, Math.floor(start / STATION_M)), lastStation = Math.min(stations.count - 1, Math.ceil(end / STATION_M));
  const ownDistance = (x: number, z: number) => {
    let d = Infinity;
    for (let k = firstStation; k <= lastStation; k += 4) d = Math.min(d, Math.hypot(stations.x[k]! - x, stations.z[k]! - z));
    return d;
  };
  const leaves: number[] = [];
  let visited = 0;
  const step = ROOT * UNIT_M;
  for (let i = Math.floor((x0 - reach - 400) / step) * ROOT; i * UNIT_M < x1 + reach + 400; i += ROOT) for (let j = Math.floor((z0 - reach - 400) / step) * ROOT; j * UNIT_M < z1 + reach + 400; j += ROOT) {
    const stack = [i, j, ROOT];
    while (stack.length) {
      const s = stack.pop()!, b = stack.pop()!, a = stack.pop()!;
      const half = s * UNIT_M / 2, cx = a * UNIT_M + half, cz = b * UNIT_M + half;
      if (s >= 8 && ownDistance(cx, cz) > reach + half * 1.42 + 460) continue;
      // Well inside another tile's stretch: nothing here is ours, and its cells are the finest.
      if (s <= 32 && s >= 4) { road.find(cx, cz); const off = Math.max(start - road.chainage, road.chainage - end); if (road.distance < 150 && off > 500 && off < 2000) continue; }
      if (split(a, b, s)) { const h = s / 2; stack.push(a, b, h, a + h, b, h, a, b + h, h, a + h, b + h, h); continue; }
      if (ownerOf(a, b, s)) leaves.push(a, b, s);
      if (++visited % 2048 === 0) yield;
    }
  }
  yield;

  // ---- Vertices --------------------------------------------------------------------------------
  const ids = new Map<number, number>(), vi: number[] = [], vj: number[] = [], indices: number[] = [], borderIds = new Set<number>(), touchesOwn: boolean[] = [];
  const vertex = (i: number, j: number) => { const k = vertexKey(i, j); let id = ids.get(k); if (id === undefined) { id = vi.length; ids.set(k, id); vi.push(i); vj.push(j); touchesOwn.push(false); } return id; };
  /** Points along the side of a cell from (i, j) in direction (di, dj), the neighbour cell of the same size at (ni, nj); the last corner is left out. */
  const side = (out: number[], i: number, j: number, di: number, dj: number, ni: number, nj: number, s: number, mine: boolean): void => {
    if (s > 1 && divided(ni, nj, s)) {
      const h = s / 2, across = di !== 0 ? nj < j : ni < i;
      // The half cells of the neighbour that touch this side.
      const ai = di !== 0 ? (di > 0 ? i : i - h) : across ? ni + h : ni, aj = dj !== 0 ? (dj > 0 ? j : j - h) : across ? nj + h : nj;
      side(out, i, j, di, dj, ai, aj, h, mine);
      side(out, i + di * h, j + dj * h, di, dj, ai + di * h, aj + dj * h, h, mine);
      return;
    }
    const a = vertex(i, j); out.push(a);
    if (!mine) return;
    // Find the neighbour cell that really lies there, and mark the edge when it is another tile's.
    let ci = ni, cj = nj, cs = s;
    while (cs < ROOT) { const p = cs * 2, pi = Math.floor(ci / p) * p, pj = Math.floor(cj / p) * p; if (divided(pi, pj, p)) break; ci = pi; cj = pj; cs = p; }
    if (ownerOf(ci, cj, cs) === 0) { borderIds.add(a); borderIds.add(vertex(i + di * s, j + dj * s)); }
  };
  const polygons: number[][] = [], centres: number[] = [];
  let shared = 0;
  for (let l = 0; l < leaves.length; l += 3) {
    if (l % 3072 === 0) yield;
    const i = leaves[l]!, j = leaves[l + 1]!, s = leaves[l + 2]!, mine = ownerOf(i, j, s) === 1, points: number[] = [];
    side(points, i, j, 0, 1, i - s, j, s, mine);
    side(points, i, j + s, 1, 0, i, j + s, s, mine);
    side(points, i + s, j + s, 0, -1, i + s, j, s, mine);
    side(points, i + s, j, -1, 0, i, j - s, s, mine);
    if (mine) for (const p of points) touchesOwn[p] = true; else shared++;
    polygons.push(points);
    if (points.length > 4 && s > 1) { const c = vertex(i + s / 2, j + s / 2); if (mine) touchesOwn[c] = true; centres.push(c); } else centres.push(-1);
  }
  yield;
  const count = vi.length, height = new Float64Array(count), cap = new Float64Array(count), firm = new Uint8Array(count), unknown = new Uint8Array(count);
  const stats = { cells: polygons.length, shared, raised: 0, lowered: 0, joined: 0 };
  const surfaceY = new Float64Array(water ? count : 0).fill(NaN), underWater = new Uint8Array(water ? count : 0);
  for (let v = 0; v < count; v++) {
    if (v % 1024 === 0) yield;
    const x = vi[v]! * UNIT_M, z = vj[v]! * UNIT_M, r = bodies.at(x, z), survey = natural.at(x, z)?.height;
    let land = survey ?? (r.foot < Infinity ? r.foot : road.find(x, z).y - 2);
    // Far up a valley side, past everything surveyed, the ground stops.
    if (survey === undefined && road.find(x, z).distance > GROUND_REACH_M) unknown[v] = 1;
    if (r.foot < Infinity) { height[v] = Math.min(r.foot, r.hardCap); firm[v] = 1; continue; }
    const shaped = water && shapeLand(water, route.frame, x, land, z, road.find(x, z).distance);
    if (shaped) { land = shaped.land; surfaceY[v] = shaped.surfaceY - anchor.y; if (shaped.wet) underWater[v] = WATER_TONES.indexOf(shaped.tone) + 1; }
    // Toes and tops of slopes are rounded, more so away from the pavement.
    const round = Math.min(3, Math.max(0, r.edge - 4) * .3);
    let h = roundedMax(land, r.support, round);
    if (h > land) stats.raised++;
    if (h > r.cap - round) { h = -roundedMax(-h, -r.cap, round); stats.lowered++; }
    height[v] = h; cap[v] = r.cap;
  }
  const positions = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) { positions[v * 3] = vi[v]! * UNIT_M - anchor.x; positions[v * 3 + 1] = height[v]! - anchor.y; positions[v * 3 + 2] = vj[v]! * UNIT_M - anchor.z; }
  input.carve?.(positions);
  yield;

  // ---- Meeting the tiles that already stand ----------------------------------------------------
  const offsets: number[] = [], offsetCells = new Map<number, number[]>();
  for (const v of borderIds) {
    const k = vertexKey(vi[v]!, vj[v]!);
    for (const n of neighbours) {
      const y = n.border.get(k); if (y === undefined) continue;
      const by = y - anchor.y - positions[v * 3 + 1]!;
      firm[v] = 2; positions[v * 3 + 1] = y - anchor.y; stats.joined++;
      const at = offsets.push(positions[v * 3]!, positions[v * 3 + 2]!, by) - 3, c = vertexKey(Math.floor(positions[v * 3]! / JOIN_M), Math.floor(positions[v * 3 + 2]! / JOIN_M)), list = offsetCells.get(c);
      if (list) list.push(at); else offsetCells.set(c, [at]);
      break;
    }
  }
  if (offsets.length) for (let v = 0; v < count; v++) {
    if (firm[v]) continue;
    const x = positions[v * 3]!, z = positions[v * 3 + 2]!, ci = Math.floor(x / JOIN_M), cj = Math.floor(z / JOIN_M);
    let sum = 0, weight = 0, nearest = JOIN_M;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const at of offsetCells.get(vertexKey(ci + i, cj + j)) ?? []) {
      const d = Math.hypot(offsets[at]! - x, offsets[at + 1]! - z); if (d >= JOIN_M) continue;
      const w = 1 / (d * d + 4); sum += w * offsets[at + 2]!; weight += w; nearest = Math.min(nearest, d);
    }
    if (weight) positions[v * 3 + 1] = Math.min(positions[v * 3 + 1]! + sum / weight * smooth(1 - nearest / JOIN_M), cap[v]! - anchor.y);
  }
  // Two sections' surveys can differ by metres where they meet: the ground made second eases onto the first.
  for (const [across, edge, sign] of [[input.across?.before, start, 1], [input.across?.after, end, -1]] as const) {
    if (!across) continue;
    for (let v = 0; v < count; v++) {
      if (v % 1024 === 0) yield;
      const x = vi[v]! * UNIT_M, z = vj[v]! * UNIT_M, into = (road.find(x, z).chainage - edge) * sign;
      if (into > 260 || road.distance > reach) continue;
      // Where both have ground (the inside of a bend), at its height just below it; from there out, easing.
      const over = across(x, z), easeM = sectionJoinM(joins.wide, road.distance), near = over === undefined ? !joins.wide || into < easeM ? nearestAcross(across, x, z, easeM, joins.wide && road.distance > FAR_CELLS_M ? naturalAt : undefined) : undefined : { y: over - .1, distance: 0 };
      if (!near) continue;
      // Near the road a bed stays under its water, and the shore above it.
      const wetland = joins.wide && water && road.distance < FAR_CELLS_M;
      if (wetland && over === undefined && underWater[v]) continue;
      const here = near.own === undefined ? undefined : naturalAt(x, z), slope = here === undefined ? 0 : (here - near.own!) * smooth((road.distance - FAR_CELLS_M) / 300);
      const h = positions[v * 3 + 1]! + (near.y + slope - anchor.y - positions[v * 3 + 1]!) * smooth(1 - near.distance / easeM);
      const shore = wetland && positions[v * 3 + 1]! > surfaceY[v]! ? surfaceY[v]! + .1 : -Infinity;
      positions[v * 3 + 1] = firm[v] ? Math.min(positions[v * 3 + 1]!, h) : Math.min(Math.max(h, shore), cap[v]! - anchor.y);
    }
  }
  // Past the join the ground sinks under the other section's, whichever is made first.
  for (const [joined, edge, sign] of [[joins.before, start, 1], [joins.after, end, -1]] as const) if (joined) for (let v = 0; v < count; v++) {
    const x = vi[v]! * UNIT_M, z = vj[v]! * UNIT_M, beyond = (edge - road.find(x, z).chainage) * sign, past = sign < 0 && beyond > 0 && joins.pastNext ? Math.min(beyond, joins.pastNext(x, z)) : beyond;
    if (past > 0 && past < 200) positions[v * 3 + 1]! -= .05 + (joins.wide ? Math.min(past, WIDE_SINK_M) : past) * .12 + (road.distance < 40 ? .4 * smooth(past / 8) : 0);
  }
  for (let v = 0; v < count; v++) if (!touchesOwn[v]) { positions[v * 3 + 1]! -= SHARED_DROP_M; if (water) surfaceY[v]! -= SHARED_DROP_M / 2; }
  // Fills and tile seams can stand out of the water where the map has it.
  if (water) for (let v = 0; v < count; v++) if (underWater[v] && positions[v * 3 + 1]! > surfaceY[v]! - .02) underWater[v] = 0;
  const border = new Map<number, number>();
  for (const v of borderIds) border.set(vertexKey(vi[v]!, vj[v]!), positions[v * 3 + 1]! + anchor.y);

  // ---- Triangles (facing up) -------------------------------------------------------------------
  const y = (v: number) => positions[v * 3 + 1]!;
  polygons.forEach((p, k) => {
    if (p.some(v => unknown[v])) return;
    const c = centres[k]!;
    if (c >= 0) { for (let n = 0; n < p.length; n++) indices.push(c, p[n]!, p[(n + 1) % p.length]!); return; }
    const [a, b, d, e] = p as [number, number, number, number];
    // Split along the diagonal that bends less.
    if (Math.abs(y(a) - y(d)) <= Math.abs(y(b) - y(e))) indices.push(a, b, d, a, d, e); else indices.push(a, b, e, b, d, e);
  });
  const drawn = water ? waterOverGround(positions, indices, surfaceY, underWater, anchor) : [];
  const cut = boxes.length ? cutBoxes(positions, indices, boxes, anchor) : { positions, indices: Uint32Array.from(indices) };
  return { ...cut, border, heights: own, approaches, water: drawn, stats };
}

/** The other section's ground nearest to a point it does not reach, looking out in eight directions; `own` is this section's land at the same places. */
function nearestAcross(across: (x: number, z: number) => number | undefined, x: number, z: number, reachM: number, natural?: (x: number, z: number) => number | undefined): { y: number; distance: number; own?: number } | undefined {
  for (let d = 4; d < reachM; d += d < 24 ? 4 : d < SECTION_JOIN_M ? 8 : 24) {
    let sum = 0, own = 0, found = 0, known = 0;
    for (let k = 0; k < 8; k++) {
      const px = x + Math.cos(k * Math.PI / 4) * d, pz = z + Math.sin(k * Math.PI / 4) * d, y = across(px, pz); if (y === undefined) continue;
      sum += y; found++;
      const n = natural?.(px, pz); if (n !== undefined) { own += n; known++; }
    }
    if (found) return { y: sum / found, distance: d, ...(known === found ? { own: own / known } : {}) };
  }
  return undefined;
}

/** Cuts portal boxes out of the ground, exactly along their walls. */
function cutBoxes(positions: Float32Array, indices: readonly number[], boxes: readonly PortalBox[], anchor: Vec3): { positions: Float32Array; indices: Uint32Array } {
  const p: number[] = Array.from(positions), kept: number[] = [];
  type P = readonly [number, number, number];
  /** Splits a polygon by a line: the part where `f` is negative (outside) and the rest. */
  const part = (poly: readonly P[], f: (q: P) => number, outside: boolean): P[] => {
    const out: P[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!, fa = f(a), fb = f(b);
      if (outside ? fa <= 0 : fa >= 0) out.push(a);
      if (fa * fb < 0) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
    }
    return out;
  };
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [0, 1, 2].map(k => { const v = indices[t + k]! * 3; return [p[v]!, p[v + 1]!, p[v + 2]!] as P; });
    let polygons: P[][] | null = null;
    for (const b of boxes) {
      const lx = b.x - anchor.x, lz = b.z - anchor.z, depth = (q: P) => (q[0] - lx) * b.ix + (q[2] - lz) * b.iz, lateral = (q: P) => (q[0] - lx) * b.rx + (q[2] - lz) * b.rz;
      const planes = [depth, (q: P) => b.depth - depth(q), (q: P) => lateral(q) - b.left, (q: P) => b.right - lateral(q)];
      if (planes.some(f => tri.every(q => f(q) <= 0))) continue;
      polygons = (polygons ?? [tri]).flatMap(poly => {
        const outside: P[][] = [];
        let rest: P[] = poly;
        for (const f of planes) { const o = part(rest, f, true); if (o.length > 2) outside.push(o); rest = part(rest, f, false); if (rest.length < 3) break; }
        return outside;
      });
    }
    if (!polygons) { kept.push(indices[t]!, indices[t + 1]!, indices[t + 2]!); continue; }
    for (const poly of polygons) {
      const base = p.length / 3; for (const q of poly) p.push(...q);
      for (let k = 2; k < poly.length; k++) {
        const a = poly[0]!, b = poly[k - 1]!, c = poly[k]!;
        if (Math.abs((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])) > 1e-7) kept.push(base, base + k - 1, base + k);
      }
    }
  }
  return { positions: Float32Array.from(p), indices: Uint32Array.from(kept) };
}

export function corridorGround(input: CorridorGroundInput): CorridorGround {
  const steps = corridorGroundSteps(input);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
