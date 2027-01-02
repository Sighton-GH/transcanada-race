import {paveRows,pavingEdges} from './lane-paving';
import {trials} from '../trials/pack-3';
import { westboundProfile, westRise } from './westbound';
import { rivers } from './generated/river-structures';
import { deckBoundaryStations, mappedDeckSides, mappedOuterCapRail, railUnderDirectionalDeck } from './directional-bridges';
import { commonBridgeBoundaryStations,mappedCommonBridgeAt } from './common-bridge-overrides';
import { canyonDeck } from './canyon';
import type { RouteSample, WorldRoute } from './route';
import { openingSection, MEDIAN_BARRIER_WIDTH_M, MEDIAN_VERGE_M, oppositeCarriageway, UNDIVIDED_VERGE_M } from './carriageway';
import { atYard } from './fuel-stations';
import { APART_M, medianAt, outsideOpenAt, type MedianProfile } from './medians';
import { ROAD_SURFACE_RISE_M, roadRows, rowPoint, type RoadMeshSample } from './road-surface';
import { SHOULDER_SURFACE_RISE_M } from './interchanges';
import { railRunSteps, type RailRow } from './median-rails';
import { threeValleyBarrierHeight } from './three-valley-barriers';
import {portMannBarrierHeight} from './port-mann-guardrails';
import { appendTunnelLining, type LiningRow, tunnelSpanAt, tunnelSpans } from './tunnel-lining';

/** Mapped water can lower the finished ground by this many metres after
 * bridge foundations have already been placed on the graded surface. */
export const WATER_BED_M = 2.1;

/** A surface in tile-anchored coordinates: local position = vertex + anchor. */
export interface GradedSurface { positions: Float32Array; indices: Uint32Array; uvs: number[]; /** What cars meet, where that is not what is drawn (SurfaceMesh.solid). */ solid?: Uint32Array }
/** Barriers and rails count their own length again after so much road, metres. */
const WALL_UV_M = 900;
export interface CorridorGradingInput {
  route: WorldRoute;
  anchor: Readonly<{ x: number; y: number; z: number }>;
  interval: readonly [number, number];
  shoulder: Readonly<GradedSurface>;
  /** Exact runtime shoulder row stations, if rebuilt from the source. */
  stations?: readonly number[];
  /** The tile's finished ground (corridor-ground.ts), already shaped to the road. */
  terrain: Readonly<GradedSurface>;
  /** Where to model the other direction's carriageway beyond the median barrier. */
  opposite?: (chainage: number) => boolean;
  /** Where a ramp leaves or joins (side 1: right of travel, 0: left): no outside skirt or guardrail there. */
  medianPavement?: (s: number, x: number, z: number, margin: number) => number | undefined;
  openings?: (chainage: number, side: 0 | 1) => boolean;
  /** The interval ends where another section of the route takes over. */
  runsOn?: boolean;
  /** Where a lower road runs right beside the edge: a wall holds the edge there, not a slope. */
  walled?: (chainage: number, side: 0 | 1) => boolean;
  /** Whether a road passes under a point of a bridge: no column stands there. */
  roadBelow?: (x: number, z: number, chainage: number) => boolean;
  /** Bridge spans kept free of piers (main navigation spans), as chainage ranges. */
  clearSpans?: ReadonlyArray<readonly [number, number]>;
  /** Two-way undivided road (RoutePackage.undivided): symmetric shoulders, no median
   * barrier, and lined tunnels with the terrain left closed over them. A function marks the
   * undivided chainages of a leg that is divided in places (RoutePackage.dividedSpans);
   * those chainages get no median, median barrier or median rails. */
  undivided?: Undivided;
  /** Median at a chainage (default: the route's, src/world/medians.ts). */
  median?: (chainage: number) => MedianProfile;
  /** Where the outside roadside is open: no guardrail on drops, only on bridges (default: the route's). */
  outsideOpen?: (chainage: number) => boolean;
}
/** Whether, or where, the road is two-way undivided: see CorridorGradingInput.undivided. */
export type Undivided = boolean | ((chainage: number) => boolean);
/** The route's own Undivided: all of it, none of it, or all but its divided spans. */
export function routeUndivided(route: Pick<WorldRoute, 'undivided' | 'data' | 'undividedAt'>): Undivided {
  return route.undivided && route.data.dividedSpans?.length ? chainage => route.undividedAt(chainage) : route.undivided;
}
export const undividedTest = (undivided: Undivided | undefined) => typeof undivided === 'function' ? undivided : () => undivided === true;
/** Share of the divided cross-section at a chainage (WorldRoute.dividedShare where the leg is divided in places). */
export const sectionShare = (route: WorldRoute, undivided: Undivided | undefined): ((chainage: number) => number) =>
{
  const test = undividedTest(undivided), share = typeof route.dividedShare === 'function' ? (chainage: number) => route.dividedShare(chainage) : () => 1;
  return chainage => test(chainage) ? 0 : share(chainage);
};
export interface CorridorGradingResult {
  shoulder: GradedSurface;
  /** The ground given, with the verges and the grass median. */
  terrain: GradedSurface;
  /** Pavement of the opposite carriageway, to be appended to the road surface (empty if none). */
  opposite: GradedSurface;
  /** Concrete median barrier and outside barriers: their own surface, so they render as concrete
   * rather than shoulder gravel. Collides exactly as before (same triangles, both windings). */
  barrier: GradedSurface;
  /** Bridge structure: deck fascia and soffit, pier caps and columns, abutments and wing walls.
   * Solid concrete: every face has both windings, so it is seen and collides from either side. */
  structure: GradedSurface;
  /** Steel cable or W-beam barrier in a grass median (galvanised steel; collides). */
  rail: GradedSurface;
  stats: { rows: number; skirtRows: number; medianBarrierRows: number; outsideBarrierRows: number; oppositeRows: number; piers: number; tunnelRows: number;
    /** Closed ends of barrier runs, and bridge-end abutments. */
    barrierEnds: number; abutments: number;
    /** Rows with a grass (or narrow transition) median strip between the carriageways, and rows with a parapet on the other deck's inside edge (twin bridges). */
    medianStripRows: number; railRows: number; twinParapetRows: number };
}

/** Width of the verge that slopes from a pavement or shoulder edge down into the ground. */
export const VERGE_M = 2.6;
/** What is left of it behind a retaining wall. */
export const WALL_VERGE_M = .1;
/** How far a verge's foot is buried. */
export const VERGE_FOOT_M = .18;
/** Distance beyond the shoulder edge where the fall of the ground decides on a guardrail. */
const GUARDRAIL_PROBE_M = 12;
export const BARRIER_HEIGHT_M = .9;
/** End piece of a concrete barrier: how far it slopes, how high it still stands there, and how far it turns from the road. */
const BARRIER_END_M = 4, BARRIER_END_HEIGHT_M = .12, BARRIER_END_FLARE_M = .45;
export const BARRIER_WIDTH_M = MEDIAN_BARRIER_WIDTH_M;
/** Outward crossfall of the opposite carriageway's pavement. */
export const OPPOSITE_CROSSFALL = .02;
/** An outside guardrail is placed where the ground drops more than this beside the shoulder. */
export const GUARDRAIL_DROP_M = 4.2;
/** Depth of a bridge deck (slab and girders) below the pavement edge. */
export const DECK_DEPTH_M = 1.8;
/** Shortest pier spacing along a bridge (taller bridges space them further, up to 110 m),
 * and the smallest clearance under the deck that gets piers. */
export const PIER_SPACING_M = 42;
export const PIER_MIN_CLEARANCE_M = 2.5;
/** Twin decks farther apart than this stand on abutments of their own. */
const TWIN_ABUTMENT_M = 8;
/** So far from a bridge's end its slab may run on under the approach road, while the ground there lies below it. */
const APPROACH_SLAB_M = 60;
/** Grass median strip: stations across it (fractions of its width) and how far each sags below
 * the line between the two verges, as a share of the swale depth (a rounded V). */
export const MEDIAN_STATIONS = [0, .12, .3, .5, .7, .88, 1] as const;
export const MEDIAN_SAG = [0, .3, .8, 1, .8, .3, 0] as const;
// Additional ground samples between the usual stations where a ramp descends.
const medianSamples = MEDIAN_STATIONS.flatMap((f,i) => i === 0 ? [f] :
  Array.from({length: 8}, (_,k) => f - (f - MEDIAN_STATIONS[i-1]!) * (7-k) / 8));
const medianSag = new Map<number,number>(medianSamples.map((f,i) => {
  const k = Math.floor(i/8), t = i%8/8;
  return [f, MEDIAN_SAG[k]! * (1-t) + (MEDIAN_SAG[k+1] ?? 0) * t];
}));
const FLAT_MEDIAN: readonly number[] = [0, 1];

/** One cross-section of the highway as drawn (tile-anchored), from a left/right pair of its shoulder strip. */
export interface CorridorRow {
  chainage: number; left: [number, number, number]; right: [number, number, number]; outLeft: [number, number]; outRight: [number, number]; bridge: boolean; bridgeEast: boolean; bridgeWest: boolean; directional: boolean; tunnel: boolean;
  /** Opposite carriageway beyond the median: distances out from `left` and heights, and the median between. */
  opposite?: { verge: number; inner: number; outer: number; edge: number; innerY: number; outerY: number; edgeY: number; median: MedianProfile;
    /** Too far apart for one formation: each direction has its own banks, and the land between stays as it is. */
    apart?: boolean };
  /** The two directions still share one pavement here: no median yet. */
  opening?: boolean;
}
/** Share of the divided cross-section (WorldRoute.dividedShare) from which the median and its barrier stand between the two directions. */
export const MEDIAN_FROM_SHARE = .9;
/** How far the far lanes and the shoulder run on over a join between two sections. */
const JOIN_LAP_M = 1.1;
/** The one pavement lies this much over the gravel edge it covers. */
const OPENING_LIFT_M = .015;
type Row = CorridorRow;
export type CorridorRowInput = Pick<CorridorGradingInput, 'route' | 'anchor' | 'interval' | 'opposite' | 'undivided' | 'median' | 'stations'>;
/** The cross-section at a pair of shoulder vertices (either order). `known` skips looking it up on the route. */
export function corridorRow(input: CorridorRowInput, a: [number, number, number], b: [number, number, number], known?: { chainage: number; sample: RouteSample }): CorridorRow {
  const { route, anchor } = input, [start, end] = input.interval;
  const at = known ?? route.project((a[0] + b[0]) / 2 + anchor.x, (a[2] + b[2]) / 2 + anchor.z, (start + end) / 2, (end - start) / 2 + 400);
  const heading = at.sample.heading, rx = Math.cos(heading), rz = -Math.sin(heading);
  if ((b[0] - a[0]) * rx + (b[2] - a[2]) * rz < 0) [a, b] = [b, a];
  const span = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
  const ox = (b[0] - a[0]) / span, oz = (b[2] - a[2]) / span;
  const lined = input.undivided !== undefined && input.undivided !== false;
  const mappedDeck=mappedDeckSides(route,at.chainage),shared=at.sample.structure === 'bridge' || !!canyonDeck(route.id, at.chainage) || !!rivers[route.id]?.some(d => d.from <= at.chainage && at.chainage <= d.to);
  const {east,west}=mappedDeck??{east:shared,west:shared};
  const row: CorridorRow = { chainage: at.chainage, left: a, right: b, outLeft: [-ox, -oz], outRight: [ox, oz], bridge: east||west, bridgeEast:east,bridgeWest:west,directional:!!mappedDeck,tunnel: lined && !!tunnelSpanAt(tunnelSpans(route), at.chainage) };
  if (input.opposite?.(at.chainage)) {
    const mapped = input.median ? undefined : westboundProfile(route.id, at.chainage, at.sample.width);
    const median = input.median?.(at.chainage) ?? medianAt(route.id, at.chainage);
    const c = openingSection(at.sample.width, sectionShare(route, input.undivided)(at.chainage)), o = mapped ?? oppositeCarriageway(at.sample.width, median.gapM);
    const inner = c.vergeLeftM - o.pavedInnerM, outer = c.vergeLeftM - o.pavedOuterM, edge = c.vergeLeftM - o.vergeOuterM;
    // In the joined frame the shoulder already contains the tilt from its
    // baked left edge. Measure the new rise from the east centre datum once.
    const innerY = mapped ? a[1] + mapped.blend * (at.sample.y + .04 - anchor.y - a[1]) + westRise(route, at.chainage, mapped) : a[1];
    const outerY = innerY - OPPOSITE_CROSSFALL * (outer - inner);
    // The other direction's inside verge starts this far out from ours (the barrier's width across a concrete median).
    row.opposite = { verge: inner - MEDIAN_VERGE_M, inner, outer, edge, innerY, outerY, edgeY: outerY - .05, median, ...(inner - MEDIAN_VERGE_M > APART_M ? { apart: true } : {}) };
    // Where a two-way road opens into this one, the other direction's lanes drift out beside ours on one pavement; the median begins once there is room for it.
    const share = lined || route.data?.undividedFromM !== undefined ? sectionShare(route, input.undivided)(at.chainage) : 1;
    if (share < 1) {
      const o = row.opposite, open = share >= MEDIAN_FROM_SHARE, shut = c.vergeLeftM - c.pavedLeftM; o.outer = shut + (outer - shut) * share; o.edge = o.outer - shut + (edge - outer + shut) * share; o.outerY = a[1] - OPPOSITE_CROSSFALL * Math.max(0, o.outer - inner); o.edgeY = o.outerY - .05;
      if (!open) { o.verge = 0; o.inner = c.vergeLeftM - c.pavedLeftM - .04; o.innerY += OPENING_LIFT_M; row.opening = true; }
    }
  }
  return row;
}
/** A median wider than the concrete barrier's: the two decks of a bridge stand apart (twin bridges). */
const wide = (row: Row) => !!row.opposite && (row.directional || row.opposite.median.barrier !== 'concrete');
const vergeBridge=(row:Row,side:number)=>side===0&&row.opposite?row.bridgeWest:row.bridgeEast;

/** Where a verge stops (at a bridge or an abutment's walls): its last column sunk into the ground a little further on, so its open side never shows. */
export function vergeEnd(points: ReadonlyArray<readonly [number, number, number]>, along: readonly [number, number], ground: (x: number, z: number) => number | null | undefined): Array<[number, number, number]> {
  return points.map(p => { const x = p[0] + along[0] * 1.6, z = p[2] + along[1] * 1.6; return [x, Math.min(p[1] - .1, (ground(x, z) ?? p[1] - 1.5) - .2), z]; });
}

/**
 * The verge beside a pavement edge: a short slope from the edge itself down into the ground, so
 * the road is joined to it whatever the grid of the ground does there. Returns the points from the
 * edge outwards and how far the ground lies below the edge at the foot.
 */
export function vergeProfile(edge: readonly [number, number, number], out: readonly [number, number], ground: (x: number, z: number) => number | null | undefined, width = VERGE_M): { points: Array<[number, number, number]>; fall: number } {
  const at = (d: number) => [edge[0] + out[0] * d, edge[2] + out[1] * d] as const, [x, z] = at(width), y = ground(x, z) ?? edge[1] - .5;
  const foot = Math.min(y, edge[1] - .1) - VERGE_FOOT_M, [mx, mz] = at(width * .4);
  return { points: [[edge[0], edge[1], edge[2]], [mx, edge[1] + (foot - edge[1]) * .32, mz], [x, foot, z]], fall: edge[1] - y };
}

class TriangleGrid {
  private cells = new Map<string, number[]>();
  constructor(private positions: Float32Array, private indices: Uint32Array, private size = 32) {
    for (let t = 0; t < indices.length; t += 3) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let k = 0; k < 3; k++) {
        const v = indices[t + k]! * 3;
        minX = Math.min(minX, positions[v]!); maxX = Math.max(maxX, positions[v]!);
        minZ = Math.min(minZ, positions[v + 2]!); maxZ = Math.max(maxZ, positions[v + 2]!);
      }
      for (let cx = Math.floor(minX / size); cx <= Math.floor(maxX / size); cx++)
        for (let cz = Math.floor(minZ / size); cz <= Math.floor(maxZ / size); cz++) {
          const key = cx + ':' + cz, list = this.cells.get(key);
          if (list) list.push(t); else this.cells.set(key, [t]);
        }
    }
  }
  height(x: number, z: number): number | null {
    const p = this.positions, list = this.cells.get(Math.floor(x / this.size) + ':' + Math.floor(z / this.size));
    if (!list) return null;
    for (const t of list) {
      const a = this.indices[t]! * 3, b = this.indices[t + 1]! * 3, c = this.indices[t + 2]! * 3;
      const x1 = p[a]!, z1 = p[a + 2]!, x2 = p[b]!, z2 = p[b + 2]!, x3 = p[c]!, z3 = p[c + 2]!;
      const det = (z2 - z3) * (x1 - x3) + (x3 - x2) * (z1 - z3);
      if (Math.abs(det) < 1e-9) continue;
      const l1 = ((z2 - z3) * (x - x3) + (x3 - x2) * (z - z3)) / det;
      const l2 = ((z3 - z1) * (x - x3) + (x1 - x3) * (z - z3)) / det;
      const l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      return l1 * p[a + 1]! + l2 * p[b + 1]! + l3 * p[c + 1]!;
    }
    return null;
  }
}

/** Least-squares affine UV map u,v = f(x, z) of a terrain tile, so skirt texels match the ground. */
export function fitUv(positions: Float32Array, uvs: readonly number[]): (x: number, z: number) => [number, number] {
  const n = positions.length / 3;
  let sxx = 0, sxz = 0, szz = 0, sx = 0, sz = 0, su = [0, 0, 0], sv = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3]!, z = positions[i * 3 + 2]!, u = uvs[i * 2]!, v = uvs[i * 2 + 1]!;
    sxx += x * x; sxz += x * z; szz += z * z; sx += x; sz += z;
    su = [su[0]! + u * x, su[1]! + u * z, su[2]! + u]; sv = [sv[0]! + v * x, sv[1]! + v * z, sv[2]! + v];
  }
  const m = [[sxx, sxz, sx], [sxz, szz, sz], [sx, sz, n]];
  const solve = (r: number[]) => {
    const a = m.map((row, i) => [...row, r[i]!]);
    for (let col = 0; col < 3; col++) {
      let pivot = col;
      for (let row = col + 1; row < 3; row++) if (Math.abs(a[row]![col]!) > Math.abs(a[pivot]![col]!)) pivot = row;
      [a[col], a[pivot]] = [a[pivot]!, a[col]!];
      if (Math.abs(a[col]![col]!) < 1e-12) return [0, 0, r[2]! / Math.max(1, n)];
      for (let row = 0; row < 3; row++) if (row !== col) {
        const f = a[row]![col]! / a[col]![col]!;
        for (let k = col; k < 4; k++) a[row]![k]! -= f * a[col]![k]!;
      }
    }
    return [a[0]![3]! / a[0]![0]!, a[1]![3]! / a[1]![1]!, a[2]![3]! / a[2]![2]!];
  };
  const cu = solve(su), cv = solve(sv);
  return (x, z) => [cu[0]! * x + cu[1]! * z + cu[2]!, cv[0]! * x + cv[1]! * z + cv[2]!];
}

/** The source strips are a bare carriageway (road) and a narrow gravel band (shoulder)
 * centred on the NRN line. A BC freeway has a full-width paved outside shoulder, a
 * narrower paved median shoulder and a little gravel rounding beyond. This moves each
 * left/right vertex pair of both strips to that cross-section at the route's (checked)
 * width, keeping the pair's height and crossfall, so the road is paved out to the
 * shoulder edge and the gravel band only shows past it. Vertex order and indices are
 * unchanged, so collision, winding and tile seams stay as they were. */
export function reshapeCarriageway(input: { route: WorldRoute; anchor: Readonly<{ x: number; y: number; z: number }>; interval: readonly [number, number]; road: Float32Array; shoulder: Float32Array; undivided?: Undivided }): { road: Float32Array; shoulder: Float32Array } {
  const share = sectionShare(input.route, input.undivided), section = (width: number, chainage: number) => openingSection(width, share(chainage));
  const { route, anchor } = input, [start, end] = input.interval, middle = (start + end) / 2, radius = (end - start) / 2 + 400;
  const reshape = (source: Float32Array, edges: (width: number, chainage: number) => [number, number]) => {
    const out = new Float32Array(source);
    if (source.length % 6 !== 0) return out;
    for (let i = 0; i < source.length; i += 6) {
      const ax = source[i]!, ay = source[i + 1]!, az = source[i + 2]!, bx = source[i + 3]!, by = source[i + 4]!, bz = source[i + 5]!;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
      const projection = route.project(mx + anchor.x, mz + anchor.z, middle, radius);
      const h = projection.sample.heading, nx = Math.cos(h), nz = -Math.sin(h);
      const span = Math.hypot(bx - ax, bz - az);
      if (span < 1e-3) continue;
      const aIsLeft = (bx - ax) * nx + (bz - az) * nz >= 0;
      const slope = ((aIsLeft ? by - ay : ay - by)) / span;
      const cx = mx - nx * projection.lateral, cz = mz - nz * projection.lateral, cy = my - slope * projection.lateral;
      const [left, right] = edges(projection.sample.width, projection.chainage);
      const l = [cx + nx * left, cy + slope * left, cz + nz * left], r = [cx + nx * right, cy + slope * right, cz + nz * right];
      const [first, second] = aIsLeft ? [l, r] : [r, l];
      out.set(first, i); out.set(second, i + 3);
    }
    return out;
  };
  return {
    road: reshape(input.road, (width, chainage) => { const c = section(width, chainage); return [c.pavedLeftM, c.pavedRightM]; }),
    shoulder: reshape(input.shoulder, (width, chainage) => { const c = section(width, chainage); return [c.vergeLeftM, c.vergeRightM]; }),
  };
}

/**
 * Pavement and gravel strips of a streamed tile, rebuilt on the route's own rows
 * (road-surface.ts `roadRows`) instead of moving the package's vertices. A package carries one
 * row per source station, 10-12 m apart, which draws every bend as a polygon; the route's rows
 * are dense in bends and are the same rows the paint uses, and neighbouring tiles share their
 * seam row exactly. The package's height above its own line and its crossfall are kept, looked
 * up by station. Both strips are left/right vertex pairs in road order, so the earthworks
 * (corridorGradingSteps) start from exactly the drawn and driven shoulder edge.
 * Returns null when the package's rows are not one per source station.
 */
export function corridorStrips(input: { route: WorldRoute; anchor: Readonly<{ x: number; y: number; z: number }>; interval: readonly [number, number]; road: Float32Array; shoulder: Float32Array; undivided?: Undivided }): { road: GradedSurface; shoulder: GradedSurface; stations:readonly number[] } | null {
  const { route, anchor } = input, [start, end] = input.interval, source = roadRows(route.source), all = roadRows(route);
  const range = (rows: readonly RoadMeshSample[]) => {
    const first = rows.findIndex(row => Math.abs(row.chainage - start) < 1e-6);
    let last = first;
    while (last >= 0 && last < rows.length && rows[last]!.chainage < end - 1e-6) last++;
    return first < 0 || last >= rows.length || Math.abs(rows[last]!.chainage - end) > 1e-6 ? null : rows.slice(start === 0 ? 0 : first, last + 1);
  };
  const baked = range(source), own = range(all);
  if (!baked || !own || input.road.length !== baked.length * 6 || input.shoulder.length !== baked.length * 6) return null;
  // Only the runtime strips get extra stations. Never change the source's
  // baked mesh row count or create an extra seam at a tile boundary.
  const insert=[...deckBoundaryStations(route,start,end),...commonBridgeBoundaryStations(route,start,end)].filter(s=>s>start+1e-6&&s<end-1e-6&&!own.some(r=>Math.abs(r.chainage-s)<1e-6));
  const rows=insert.length?[...own]:own;
  for(const s of insert){
    const k=own.findIndex(r=>r.chainage>s);if(k<1)continue;
    const a=own[k-1]!,b=own[k]!,t=(s-a.chainage)/(b.chainage-a.chainage),lerp=(x:number,y:number)=>x+(y-x)*t;
    rows.push({...route.sample(s),x:lerp(a.x,b.x),y:lerp(a.y,b.y),z:lerp(a.z,b.z),heading:a.heading+Math.atan2(Math.sin(b.heading-a.heading),Math.cos(b.heading-a.heading))*t,miterScale:lerp(a.miterScale??1,b.miterScale??1)});
  }
  if(insert.length) rows.sort((a,b)=>a.chainage-b.chainage);
  const strip = (positions: Float32Array, edges: (row: RoadMeshSample) => readonly [number, number], uvAt: (lateral: number, station: number, p: readonly [number, number, number]) => readonly [number, number]): GradedSurface => {
    // Height above the line and crossfall (rise per metre to the right) of each package row.
    const above = new Float64Array(baked.length), fall = new Float64Array(baked.length);
    baked.forEach((row, i) => {
      const [ax, ay, az, bx, by, bz] = positions.subarray(i * 6, i * 6 + 6) as unknown as [number, number, number, number, number, number];
      const right = (bx - ax) * Math.cos(row.heading) - (bz - az) * Math.sin(row.heading);
      above[i] = (ay + by) / 2 + anchor.y - row.y; fall[i] = (by - ay) / right;
    });
    const out = new Float32Array(rows.length * 6), uvs: number[] = [], indices = new Uint32Array((rows.length - 1) * 6);
    // Texture coordinates count from near the tile's start: float32 cannot hold 1/60 of a metre at 600 km.
    const from = Math.floor(start / 3) * 3;
    let k = 0;
    rows.forEach((row, i) => {
      while (k + 2 < baked.length && baked[k + 1]!.chainage <= row.chainage) k++;
      const a = baked[k]!, b = baked[k + 1]!, t = Math.max(0, Math.min(1, (row.chainage - a.chainage) / (b.chainage - a.chainage)));
      const y = row.y + above[k]! + (above[k + 1]! - above[k]!) * t, slope = fall[k]! + (fall[k + 1]! - fall[k]!) * t, [left, right] = edges(row);
      [left, right].forEach((lateral, side) => {
        const p = rowPoint(row, lateral, y + slope * lateral);
        out[i * 6 + side * 3] = p[0] - anchor.x; out[i * 6 + side * 3 + 1] = p[1] - anchor.y; out[i * 6 + side * 3 + 2] = p[2] - anchor.z;
        uvs.push(...uvAt(lateral - left, row.chainage - from, p));
      });
      if (i > 0) { const a = (i - 1) * 2; indices.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], (i - 1) * 6); }
    });
    return { positions: out, indices, uvs };
  };
  const share = sectionShare(route, input.undivided), section = (row: RoadMeshSample) => openingSection(row.width, share(row.chainage));
  const asphalt=strip(input.road, row => { const c = section(row); return [c.pavedLeftM, c.pavedRightM]; }, (across, along) => [across / 3, along / 3]);
  return {
    stations:rows.map(r=>r.chainage),
    road: trials.seams==='now'?asphalt:paveRows(asphalt,rows.map(row=>pavingEdges(row.width,share(row.chainage)))),
    // Gravel is laid in ground coordinates: along the road, a narrow verge would show one streak of the texture for ever.
    shoulder: strip(input.shoulder, row => { const c = section(row); return [c.vergeLeftM, c.vergeRightM]; }, (_, __, p) => [p[0], p[2]]),
  };
}

/** Joins the highway to the ground made for it (corridor-ground.ts) and builds what stands on and
 * around it: a verge from each shoulder edge into the ground, the grass median, a concrete barrier
 * along the median side and on the outside of bridges and high fills, the other carriageway, and
 * the concrete of bridges and tunnels. Everything is derived from the loaded route and the tile's
 * own meshes, so adjacent tiles grade the same way. */
export function gradeCorridor(input: CorridorGradingInput): CorridorGradingResult {
  const steps = corridorGradingSteps(input);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** Keeps partially graded geometry private while callers give the browser time to render. */
export function* corridorGradingSteps(input: CorridorGradingInput): Generator<void, CorridorGradingResult> {
  const { route, shoulder, terrain } = input;
  const stats = { rows: 0, skirtRows: 0, medianBarrierRows: 0, outsideBarrierRows: 0, oppositeRows: 0, piers: 0, tunnelRows: 0, barrierEnds: 0, abutments: 0, medianStripRows: 0, railRows: 0, twinParapetRows: 0 };
  const outsideOpen = input.outsideOpen ?? ((chainage: number) => outsideOpenAt(route.id, chainage));
  const undividedAt = undividedTest(input.undivided), lined = input.undivided !== undefined && input.undivided !== false;
  const spans = lined ? tunnelSpans(route) : [];
  const none: GradedSurface = { positions: new Float32Array(), indices: new Uint32Array(), uvs: [] };
  const copy = (s: Readonly<GradedSurface>): GradedSurface => ({ positions: new Float32Array(s.positions), indices: new Uint32Array(s.indices), uvs: [...s.uvs] });
  const sp = shoulder.positions;
  if (sp.length % 6 !== 0 || sp.length < 12 || terrain.positions.length < 9) return { shoulder: copy(shoulder), terrain: copy(terrain), opposite: none, barrier: none, structure: none, rail: none, stats };

  // Shoulder rows are left/right vertex pairs. Orient each pair against the travel direction.
  const rows: Row[] = [];
  const count = sp.length / 6;
  for (let i = 0; i < count; i++) {
    if (i % 128 === 0) yield;
    const station=input.stations?.[i],s=station!==undefined&&(mappedDeckSides(route,station)||mappedCommonBridgeAt(route,station)!==undefined)?station:undefined;
    rows.push(corridorRow(input, [sp[i * 6]!, sp[i * 6 + 1]!, sp[i * 6 + 2]!], [sp[i * 6 + 3]!, sp[i * 6 + 4]!, sp[i * 6 + 5]!],s===undefined?undefined:{chainage:s,sample:route.sample(s)}));
  }
  const pairOnBridge = rows.map(r => r.bridgeEast);
  rows.sort((x, y) => x.chainage - y.chainage);
  stats.rows = rows.length;
  yield;
  const ground = new TriangleGrid(terrain.positions, terrain.indices);
  const protectedBelow=(x:number,z:number,s:number)=>!!input.roadBelow?.(x,z,s)||railUnderDirectionalDeck(route,x+input.anchor.x,z+input.anchor.z,s);
  const uvAt = fitUv(terrain.positions, terrain.uvs);

  // 1. Verges beside both outside edges, appended to the ground (same material and collision).
  // They run under a ramp's pavement where one leaves, and into tunnels as far as the portal.
  const tp = terrain.positions, skirtPositions: number[] = [], skirtUvs: number[] = [], skirtIndices: number[] = [];
  const base = tp.length / 3, ring = 3;
  const dropBeside: number[][] = [[], []];
  /** Ground height; at a tile's own end, where a foot can lie just past the last cell, a little back along the road. */
  const beside = (x: number, z: number, out: readonly [number, number]) => { for (const d of [0, 1, -1, 3, -3]) { const y = ground.height(x - out[1] * d, z + out[0] * d); if (y !== null) return y; } return null; };
  for (let i = 0; i < rows.length; i++) {
    if (i % 128 === 0) yield;
    const row = rows[i]!;
    const leftEdge: [number, number, number] = row.opposite ? [row.left[0] + row.outLeft[0] * row.opposite.edge, row.opposite.edgeY, row.left[2] + row.outLeft[1] * row.opposite.edge] : row.left;
    for (const [side, edge, out] of [[0, leftEdge, row.outLeft], [1, row.right, row.outRight]] as const) {
      for (const [x, y, z] of vergeProfile(edge, out, (x, z) => beside(x, z, out), input.walled?.(row.chainage, side) ? WALL_VERGE_M : VERGE_M).points) { skirtPositions.push(x, y, z); const [u, w] = uvAt(x, z); skirtUvs.push(u, w); }
      const beyond = ground.height(edge[0] + out[0] * GUARDRAIL_PROBE_M, edge[2] + out[1] * GUARDRAIL_PROBE_M);
      dropBeside[side]!.push(vergeBridge(row,side) || row.tunnel ? Infinity : beyond === null ? 0 : edge[1] - beyond);
    }
  }
  const open = (row: Row, side: 0 | 1) => (side === 1 || !!row.opposite) && !!input.openings?.(row.chainage, side);
  for (let i = 1; i < rows.length; i++) {
    if (i % 128 === 0) yield;
    const from = rows[i - 1]!, to = rows[i]!;
    if (from.tunnel && to.tunnel) continue;
    if (from.bridgeEast&&from.bridgeWest || to.bridgeEast&&to.bridgeWest) continue;
    stats.skirtRows++;
    for (let side = 0; side < 2; side++) { if(vergeBridge(from,side)||vergeBridge(to,side)) continue; for (let k = 1; k < ring; k++) {
      const p0 = base + (i - 1) * ring * 2 + side * ring + k - 1, p1 = p0 + 1;
      const q0 = base + i * ring * 2 + side * ring + k - 1, q1 = q0 + 1;
      // Upward-facing triangles on both sides of travel.
      if (side === 1) skirtIndices.push(p0, q0, p1, p1, q0, q1); else skirtIndices.push(p0, p1, q0, p1, q1, q0);
    }}
  }
  // Where a run of verge stops at a bridge.
  for (let i = 0; i < rows.length; i++) for (const to of [-1, 1]) {
    const row = rows[i]!, next = rows[i + to], back = rows[i - to];
    if (!next || !back) continue;
    for (let side = 0; side < 2; side++) {
      const r=vergeBridge(row,side),n=vergeBridge(next,side),b=vergeBridge(back,side);
      if(r===n||(r||b)===(r||n))continue;
      const at = base + i * ring * 2 + side * ring, from = Array.from({ length: ring }, (_, k) => { const v = (at - base + k) * 3; return [skirtPositions[v]!, skirtPositions[v + 1]!, skirtPositions[v + 2]!] as const; });
      const dx = next.right[0] - row.right[0], dz = next.right[2] - row.right[2], l = Math.hypot(dx, dz) || 1, end = base + skirtPositions.length / 3;
      for (const [x, y, z] of vergeEnd(from, [dx / l, dz / l], (x, z) => ground.height(x, z))) { skirtPositions.push(x, y, z); skirtUvs.push(...uvAt(x, z)); }
      for (let k = 1; k < ring; k++) {
        const p0 = at + k - 1, p1 = p0 + 1, q0 = end + k - 1, q1 = q0 + 1;
        if ((side === 1) === (to === 1)) skirtIndices.push(p0, q0, p1, p1, q0, q1); else skirtIndices.push(p0, p1, q0, p1, q1, q0);
      }
    }
  }

  // 2. Grass median between the carriageways (terrain material, collides): from our inside verge
  // edge across to the other direction's, sunk into a shallow swale; a flat strip where a
  // narrowing median meets the concrete barrier. Bridges leave the gap between twin decks open.
  let previousStrip = -1, previousStations: readonly number[] = MEDIAN_STATIONS;
  for (let i = 0; i < rows.length; i++) {
    if (i % 128 === 0) yield;
    const row = rows[i]!;
    const o = row.opposite;
    if (!o || o.apart || row.bridge || row.tunnel || o.verge <= MEDIAN_BARRIER_WIDTH_M + .05) { previousStrip = -1; continue; }
    stats.medianStripRows++;
    const y0 = row.left[1], y1 = o.innerY - .02;
    const across = (stations: readonly number[]) => {
      const at = base + skirtPositions.length / 3;
      const pavement = stations.map(f => input.medianPavement?.(row.chainage, row.left[0] + row.outLeft[0] * o.verge * f, row.left[2] + row.outLeft[1] * o.verge * f, 1.2));
      stations.forEach((f, k) => {
        const d = o.verge * f, x = row.left[0] + row.outLeft[0] * d, z = row.left[2] + row.outLeft[1] * d;
        const level = y0 + (y1 - y0) * f - o.median.swaleDepthM * (medianSag.get(f) ?? 0);
        // Between two ramps that go down side by side the grass goes down with them: no ridge stays up at the highway's height.
        const before = pavement.slice(0, k).reverse().find(y => y !== undefined), after = pavement.slice(k + 1).find(y => y !== undefined), low = pavement[k] ?? (before !== undefined && after !== undefined ? Math.max(before, after) : undefined);
        skirtPositions.push(x, low === undefined || !f || f === 1 ? level : Math.min(level, low - .17), z);
        const [u, w] = uvAt(x, z); skirtUvs.push(u, w);
      });
      return at;
    };
    // A flat strip beside the concrete barrier is one plane: a row of narrow slivers otherwise.
    const stations: readonly number[] = input.medianPavement ? medianSamples : o.median.swaleDepthM > 0 ? MEDIAN_STATIONS : FLAT_MEDIAN, before = previousStations;
    if (previousStrip >= 0) {
      const at = across(before);
      for (let k = 1; k < before.length; k++) {
        const p0 = previousStrip + k - 1, p1 = p0 + 1, q0 = at + k - 1, q1 = q0 + 1;
        // Upward-facing on the left of travel (as the left skirt).
        skirtIndices.push(p0, p1, q0, p1, q1, q0);
      }
      previousStrip = stations === before ? at : across(stations);
    } else previousStrip = across(stations);
    previousStations = stations;
  }
  // Two roads apart: a verge on each inside edge as well.
  let previousInside = -1;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!, o = row.opposite;
    if (!o?.apart || row.bridge || row.tunnel) { previousInside = -1; continue; }
    const at = base + skirtPositions.length / 3, west: [number, number, number] = [row.left[0] + row.outLeft[0] * o.verge, o.innerY - .02, row.left[2] + row.outLeft[1] * o.verge];
    for (const [edge, out] of [[row.left, row.outLeft], [west, row.outRight]] as const) for (const [x, y, z] of vergeProfile(edge, out, (x, z) => beside(x, z, out)).points) { skirtPositions.push(x, y, z); skirtUvs.push(...uvAt(x, z)); }
    if (previousInside >= 0) for (let side = 0; side < 2; side++) for (let k = 1; k < ring; k++) {
      const p0 = previousInside + side * ring + k - 1, p1 = p0 + 1, q0 = at + side * ring + k - 1, q1 = q0 + 1;
      if (side === 1) skirtIndices.push(p0, q0, p1, p1, q0, q1); else skirtIndices.push(p0, p1, q0, p1, q1, q0);
    }
    previousInside = at;
  }
  const terrainOut: GradedSurface = {
    positions: Float32Array.from([...tp, ...skirtPositions]),
    indices: Uint32Array.from([...terrain.indices, ...skirtIndices]),
    uvs: [...terrain.uvs, ...skirtUvs],
  };

  // 3. Barriers in their own surface: on the median side where the median is a concrete barrier
  // (and as the inside parapets of twin bridges), outside on bridges and high fills, and on the
  // outside edge of the other carriageway's bridge deck. Each face and each winding gets its own
  // vertices, so lighting normals stay flat and outward, and the barrier collides from either
  // side. Each run is closed at both ends, so its end is a solid face, not an open channel.
  const out = copy(shoulder);
  const bp: number[] = [], bu: number[] = [], bi: number[] = [];
  const shoulderBase = out.positions.length / 3;
  const wp: number[] = [], wu: number[] = [], wi: number[] = [];
  type Foot = { edge: readonly [number, number, number]; o: readonly [number, number]; height?: number } | null;
  const oppositeInner = (row: Row): [number, number, number] => [row.left[0] + row.outLeft[0] * row.opposite!.verge, row.opposite!.innerY - .02, row.left[2] + row.outLeft[1] * row.opposite!.verge];
  const outerLeft = (row: Row): [number, number, number] => row.opposite ? [row.left[0] + row.outLeft[0] * row.opposite.edge, row.opposite.edgeY, row.left[2] + row.outLeft[1] * row.opposite.edge] : row.left;
  const lines: Array<{ count: 'median' | 'outside' | 'twin'; foot: (row: Row, i: number) => Foot }> = [
    { count: 'median', foot: row => {
      if(row.tunnel||row.opening||undividedAt(row.chainage)||row.opposite&&wide(row)&&!row.bridgeEast)return null;
      const west=row.opposite,d=west?.median.mappedConcreteCentre?Math.max(0,(west.verge-BARRIER_WIDTH_M)/2):0;
      const edge:Edge=d&&west?[row.left[0]+row.outLeft[0]*d,row.left[1]+(west.innerY-.02-row.left[1])*d/west.verge,row.left[2]+row.outLeft[1]*d]:row.left;
      return input.medianPavement?.(row.chainage,edge[0],edge[2],4)===undefined?{edge,o:row.outLeft}:null;
    } },
    { count: 'outside', foot: (row, i) => {
      const height=!row.bridgeEast?(undividedAt(row.chainage)?threeValleyBarrierHeight(route.id,row.chainage,1):portMannBarrierHeight(route.id,row.chainage,1)):undefined;
      return !row.tunnel && (row.bridgeEast || ((height!==undefined || dropBeside[1]![i]! > GUARDRAIL_DROP_M) && !outsideOpen(row.chainage) && !atYard(route.id, row.chainage, 2))) && !open(row, 1) ? { edge: row.right, o: row.outRight, height } : null;
    } },
    // On two-way undivided road the left edge is an outside edge too: parapets on bridges, mapped barriers and guardrail on high fills.
    { count: 'outside', foot: (row, i) => {
      const height=!row.bridgeEast ? threeValleyBarrierHeight(route.id,row.chainage,0) : undefined;
      return !row.tunnel && undividedAt(row.chainage) && (row.bridgeEast || ((height!==undefined || dropBeside[0]![i]! > GUARDRAIL_DROP_M) && !outsideOpen(row.chainage))) && !input.openings?.(row.chainage, 0) ? { edge: row.left, o: row.outLeft, height } : null;
    } },
    // Twin bridges: a parapet on the other deck's inside edge too, facing across the gap.
    { count: 'twin', foot: row => (!input.medianPavement || !row.opposite || input.medianPavement(row.chainage, oppositeInner(row)[0], oppositeInner(row)[2], 4) === undefined) && !row.tunnel && row.bridgeWest && wide(row) ? { edge: oppositeInner(row), o: row.outRight } : null },
    // The other carriageway's bridge deck has a parapet on its outside edge, as ours does.
    { count: 'outside', foot: row => {
      const height=!row.bridgeWest?portMannBarrierHeight(route.id,row.chainage,-1):undefined;
      return !row.tunnel && (row.bridgeWest||height!==undefined) && !!row.opposite && !open(row,0)?{edge:outerLeft(row),o:row.outLeft,height}:null;
    } },
  ];
  type Profile = readonly (readonly [number, number, number])[];
  // End face of a run: the barrier's cross-section, both windings.
  const closeEnd = (corners: Profile, chainage: number) => {
    for (let winding = 0; winding < 2; winding++) {
      const n = wp.length / 3;
      for (const corner of corners) wp.push(...corner);
      wu.push(0, chainage, 1.2, chainage, 1.2 + BARRIER_WIDTH_M, chainage, 2.4 + BARRIER_WIDTH_M, chainage);
      if (winding === 0) wi.push(n, n + 1, n + 2, n, n + 2, n + 3); else wi.push(n, n + 2, n + 1, n, n + 3, n + 2);
    }
    stats.barrierEnds++;
  };
  for (const line of lines) {
    type RunEnd = { corners: Profile; chainage: number; row: number; o: readonly [number, number]; surface: number } | null;
    // Where the barrier itself begins or ends in the open it slopes down to the ground and away from the road; a tile's own end is cut square.
    const stop = (end: NonNullable<RunEnd>, to: 1 | -1) => {
      const beyond = rows[end.row + to], here = rows[end.row]!;
      if (!beyond || beyond.tunnel) { closeEnd(end.corners, end.chainage); return; }
      const dx = beyond.right[0] - here.right[0], dz = beyond.right[2] - here.right[2], l = Math.hypot(dx, dz) || 1, m = Math.min(l, BARRIER_END_M);
      const x = dx / l * m + end.o[0] * BARRIER_END_FLARE_M, z = dz / l * m + end.o[1] * BARRIER_END_FLARE_M, fall = (beyond.right[1] - here.right[1]) * m / l;
      const low: Profile = end.corners.map((c, k) => [c[0] + x, k === 0 || k === 3 ? c[1] + fall : end.surface + fall + BARRIER_END_HEIGHT_M, c[2] + z] as const);
      for (let winding = 0; winding < 2; winding++) for (let k = 0; k < 3; k++) {
        const n = wp.length / 3; wp.push(...end.corners[k]!, ...end.corners[k + 1]!, ...low[k]!, ...low[k + 1]!);
        const u = [0, 1.2, 1.2 + BARRIER_WIDTH_M, 2.4 + BARRIER_WIDTH_M]; wu.push(u[k]!, end.chainage, u[k + 1]!, end.chainage, u[k]!, end.chainage + to * m, u[k + 1]!, end.chainage + to * m);
        if (winding === 0) wi.push(n, n + 2, n + 1, n + 1, n + 2, n + 3); else wi.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
      }
      closeEnd(low, end.chainage + to * m);
    };
    let previous = -1, first: RunEnd = null as RunEnd, last: RunEnd = null as RunEnd;
    const finish = () => {
      if (first && last && last.chainage > first.chainage) { stop(first, -1); stop(last, 1); }
      first = last = null;
    };
    for (let i = 0; i < rows.length; i++) {
      if (i % 128 === 0) yield;
      const row = rows[i]!, foot = line.foot(row, i);
      if (!foot) { previous = -1; finish(); continue; }
      if (line.count === 'median') stats.medianBarrierRows++; else if (line.count === 'outside') stats.outsideBarrierRows++; else stats.twinParapetRows++;
      const { edge, o } = foot, at = wp.length / 3, height = foot.height ?? BARRIER_HEIGHT_M;
      const footY = edge[1] - .3;
      const corners = [
        [edge[0], footY, edge[2]], [edge[0], edge[1] + height, edge[2]],
        [edge[0] + o[0] * BARRIER_WIDTH_M, edge[1] + height, edge[2] + o[1] * BARRIER_WIDTH_M],
        [edge[0] + o[0] * BARRIER_WIDTH_M, footY, edge[2] + o[1] * BARRIER_WIDTH_M],
      ] as const;
      const end = { corners, chainage: row.chainage, row: i, o, surface: edge[1] };
      if (previous < 0) first = end;
      last = end;
      // UV v runs along the barrier in metres, u around its profile.
      const profileU = [0, 1.2, 1.2 + BARRIER_WIDTH_M, 2.4 + BARRIER_WIDTH_M];
      for (let winding = 0; winding < 2; winding++) for (let face = 0; face < 3; face++) for (let k = 0; k < 2; k++) {
        wp.push(...corners[face + k]!); wu.push(profileU[face + k]!, row.chainage);
      }
      if (previous >= 0) {
        for (let winding = 0; winding < 2; winding++) for (let face = 0; face < 3; face++) {
          const a = previous + winding * 6 + face * 2, b = a + 1, c = at + winding * 6 + face * 2, d = c + 1;
          if (winding === 0) wi.push(a, c, b, b, c, d); else wi.push(a, b, c, b, d, c);
        }
      }
      previous = at;
    }
    finish();
  }
  // Steel cable or W-beam barrier down the middle of a grass median (not on bridges).
  const rp: number[] = [], ru: number[] = [], ri: number[] = [], rs: number[] = [];
  let run: RailRow[] = [], runKind: 'cable' | 'w-beam' | null = null;
  const railKind=(row:Row)=>{
    const o=row.opposite;
    return o&&!o.apart&&!row.bridge&&!row.tunnel&&input.medianPavement?.(row.chainage,row.left[0]+row.outLeft[0]*o.verge/2,row.left[2]+row.outLeft[1]*o.verge/2,4)===undefined&&(o.median.barrier==='cable'||o.median.barrier==='w-beam')?o.median.barrier:null;
  };
  const continues=(end:RailRow,direction:-1|1,kind:'cable'|'w-beam')=>{
    const seam=input.interval[direction<0?0:1];
    if(Math.abs(end.chainage-seam)>.15||seam<=0||seam>=route.length||direction>0&&input.runsOn)return false;
    // Peek at the next real mesh row, not the neighbouring tile's cache.
    // A single shared row before a ramp/tunnel has no continuing rail.
    const all=roadRows(route);let lo=0,hi=all.length;
    while(lo<hi){const mid=(lo+hi)>>>1;if(all[mid]!.chainage<seam-1e-6)lo=mid+1;else hi=mid;}
    const sample=all[direction<0?lo-1:lo+(Math.abs((all[lo]?.chainage??Infinity)-seam)<1e-6?1:0)];if(!sample)return false;
    const c=openingSection(sample.width,sectionShare(route,input.undivided)(sample.chainage));
    const point=(d:number)=>{const p=rowPoint(sample,d,sample.y+SHOULDER_SURFACE_RISE_M);return [p[0]-input.anchor.x,p[1]-input.anchor.y,p[2]-input.anchor.z] as [number,number,number];};
    return railKind(corridorRow(input,point(c.vergeLeftM),point(c.vergeRightM),{chainage:sample.chainage,sample}))===kind;
  };
  function* flushRail(kind:'cable'|'w-beam',run:RailRow[]){
    if(run.length<2)return;
    yield* railRunSteps(kind,run,rp,ru,ri,rs,{preceding:continues(run[0]!,-1,kind),following:continues(run.at(-1)!,1,kind)});
  }
  for (const row of rows) {
    const o=row.opposite,kind=railKind(row);
    if (kind !== runKind) {
      if (runKind) yield* flushRail(runKind,run);
      run = [];
      runKind = kind;
    }
    if (!kind) continue;
    stats.railRows++;
    const d = o!.verge / 2, y0 = row.left[1], y1 = o!.innerY - .02;
    run.push({ chainage: row.chainage, base: [row.left[0] + row.outLeft[0] * d, (y0 + y1) / 2 - o!.median.swaleDepthM, row.left[2] + row.outLeft[1] * d], across: row.outLeft });
  }
  if (runKind) yield* flushRail(runKind,run);
  // A sourced outer cap rail sits on the concrete, not in the roadway or
  // median. Keep posts continuous across tile seams and stop at deck ends.
  for(const side of ['east','west'] as const){
    let cap:RailRow[]=[];
    const flush=function*(){
      if(cap.length<2)return;
      const first=cap[0]!.chainage,last=cap.at(-1)!.chainage;
      yield* railRunSteps('bridge-cap',cap,rp,ru,ri,rs,{
        preceding:Math.abs(first-rows[0]!.chainage)<.01&&mappedOuterCapRail(route,first-.01,side),
        following:Math.abs(last-rows.at(-1)!.chainage)<.01&&mappedOuterCapRail(route,last+.01,side),
      });
    };
    for(const row of rows){
      const east=side==='east',on=(east?row.bridgeEast:row.bridgeWest&&!!row.opposite)&&!row.tunnel&&!open(row,east?1:0)&&mappedOuterCapRail(route,row.chainage,side);
      if(!on){yield* flush();cap=[];continue;}
      const edge=east?row.right:outerLeft(row),o=east?row.outRight:row.outLeft;
      cap.push({chainage:row.chainage,base:[edge[0]+o[0]*BARRIER_WIDTH_M/2,edge[1]+BARRIER_HEIGHT_M,edge[2]+o[1]*BARRIER_WIDTH_M/2],across:o});
    }
    yield* flush();
  }
  // Tunnel linings and portals, in the barrier surface (concrete; collides from both sides).
  if (lined) {
    const liningRows: LiningRow[] = [];
    for (const row of rows) {
      if (!row.tunnel || !tunnelSpanAt(spans, row.chainage)) continue;
      stats.tunnelRows++;
      // Extend the lining to the outer verge of the opposing pavement.
      const shift = (row.opposite?.edge ?? 0) / 2;
      const half = Math.hypot(row.right[0] - row.left[0], row.right[2] - row.left[2]) / 2 + shift - UNDIVIDED_VERGE_M;
      const [first, last] = tunnelSpanAt(spans, row.chainage)!;
      const portal = Math.abs(row.chainage - first) < .5 ? -1 : Math.abs(row.chainage - last) < .5 ? 1 : undefined;
      liningRows.push({ chainage: row.chainage, centre: [(row.left[0] + row.right[0]) / 2 - shift * row.outRight[0], (row.left[1] + row.right[1]) / 2, (row.left[2] + row.right[2]) / 2 - shift * row.outRight[1]],
        right: row.outRight, halfSpanM: half, ...(portal ? { portal } : {}) });
    }
    appendTunnelLining(liningRows, wp, wu, wi);
  }
  // 4. Opposite carriageway: pavement (for the road surface) and its two gravel verges
  // (appended to the shoulder surface). Its bridge parapet is one of the barrier lines (3.);
  // it has no guardrail on high fills.
  const op: number[] = [], ou: number[] = [], oi: number[] = [];
  const dp: number[] = [], du: number[] = [], di: number[] = [];
  /** Deck pavement, in the road's material. */
  const deck = (points: readonly (readonly number[])[], indices: readonly number[]) => { const k = dp.length / 3; for (const list of points) for (let i = 0; i < list.length; i += 3) { dp.push(list[i]!, list[i + 1]!, list[i + 2]!); du.push(list[i]! / 3, list[i + 2]! / 3); } di.push(...indices.map(i => i + k)); };
  // The next section sets off at a slight angle: its lanes start up to a metre further on, 12 m out from the shared line.
  const seam = input.runsOn ? rows.at(-1) : undefined;
  const at = (row: Row, d: number, y: number) => { const on = row === seam ? JOIN_LAP_M : 0; return [row.left[0] + row.outLeft[0] * d + row.outLeft[1] * on, y, row.left[2] + row.outLeft[1] * d - row.outLeft[0] * on]; };
  if (seam && !seam.bridge && !seam.tunnel) {
    const v = shoulderBase + bp.length / 3, [ax, ay, az] = seam.right, [ox, oz] = seam.outRight, fx = -oz * JOIN_LAP_M, fz = ox * JOIN_LAP_M;
    bp.push(ax - ox, ay - .01, az - oz, ax, ay - .01, az, ax - ox + fx, ay - .01, az - oz + fz, ax + fx, ay - .01, az + fz);
    for (let k = 0; k < 4; k++) bu.push(k % 2, seam.chainage + (k > 1 ? JOIN_LAP_M : 0));
    bi.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    // Our own lanes end at the last station, up to half a metre short of the next section's: they run on under those.
    const c = openingSection(route.sample(seam.chainage).width, sectionShare(route, input.undivided)(seam.chainage)), whole = c.vergeRightM - c.vergeLeftM, n = op.length / 3;
    for (const on of [0, JOIN_LAP_M]) for (const d of [c.pavedLeftM, c.pavedRightM]) {
      const t = (d - c.vergeLeftM) / whole, [lx, ly, lz] = seam.left; op.push(lx + (ax - lx) * t - oz * on, ly + (ay - ly) * t + ROAD_SURFACE_RISE_M - SHOULDER_SURFACE_RISE_M - .012, lz + (az - lz) * t + ox * on); ou.push((d - c.pavedLeftM) / 3, on / 3);
    }
    oi.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
  }
  const oppositeEdges:number[][]=[];
  const oppositeStart=op.length/3,oppositeIndex=oi.length;
  let previousRow: Row | undefined; const pictureFrom = Math.floor((rows[0]?.chainage ?? 0) / 3) * 3; // Counted from near the tile's start, as on our side: float32 cannot hold 1/60 of a metre at 600 km.
  for (let i = 0; i < rows.length; i++) {
    if (i % 128 === 0) yield;
    const row = rows[i]!;
    const o = row.opposite;
    if (!o) { previousRow = undefined; continue; }
    stats.oppositeRows++;
    if(trials.seams!=='now'){
      const w=route.sample(row.chainage).width;
      oppositeEdges.push(pavingEdges(westboundProfile(route.id,row.chainage,w)?.width??w,1));
    }
    const width = o.outer - o.inner, n = op.length / 3;
    op.push(...at(row, o.inner, o.innerY), ...at(row, o.outer, o.outerY));
    ou.push(0, (row.chainage - pictureFrom) / 3, width / 3, (row.chainage - pictureFrom) / 3);
    const v = shoulderBase + bp.length / 3;
    bp.push(...at(row, o.verge, o.innerY - .02), ...at(row, o.inner, o.innerY - .005), ...at(row, o.outer, o.outerY - .005), ...at(row, o.edge, o.edgeY));
    bu.push(0, row.chainage, .3, row.chainage, 0, row.chainage, 1, row.chainage);
    if (previousRow) {
      // A source-confirmed shared concrete bridge carries a solid deck
      // between the two verges; do not leave an open grass/twin-deck gap.
      const prev=previousRow.opposite!;
      if(row.bridge&&previousRow.bridge&&o.median.mappedConcreteCentre&&prev.median.mappedConcreteCentre&&o.verge>0&&prev.verge>0){
        deck([at(previousRow,0,previousRow.left[1]),at(previousRow,prev.verge,prev.innerY-.02),at(row,0,row.left[1]),at(row,o.verge,o.innerY-.02)],[0,1,2,1,3,2]);
      }
      // Upward-facing on the left of travel (same winding as the left skirt).
      oi.push(n - 2, n - 1, n, n - 1, n + 1, n);
      if (row.bridgeWest && previousRow.bridgeWest) {
        // A bridge deck is paved to its parapets.
        deck([bp.slice(-24)], [0, 1, 4, 1, 5, 4, 2, 3, 6, 3, 7, 6]);
      } else bi.push(v - 4, v - 3, v, v - 3, v + 1, v, v - 2, v - 1, v + 2, v - 1, v + 3, v + 2);
    }
    previousRow = row;
  }
  // Our own side's deck too: the ribbon under it changes from gravel to pavement.
  const kept: number[] = [];
  for (let t = 0; t + 2 < out.indices.length; t += 3) {
    const v = [out.indices[t]!, out.indices[t + 1]!, out.indices[t + 2]!];
    if (!v.every(i => pairOnBridge[i >> 1])) { kept.push(...v); continue; }
    deck(v.map(i => [out.positions[i * 3]!, out.positions[i * 3 + 1]!, out.positions[i * 3 + 2]!]), [0, 1, 2]);
  }
  const shoulderOut: GradedSurface = {
    positions: Float32Array.from([...out.positions, ...bp]),
    indices: Uint32Array.from([...kept, ...bi]),
    uvs: [...out.uvs, ...bu],
  };
  if(trials.seams!=='now'&&oppositeEdges.length){
    const part=paveRows({positions:Float32Array.from(op.slice(3*oppositeStart)),
      indices:Uint32Array.from(oi.slice(oppositeIndex),v=>v-oppositeStart),uvs:ou.slice(2*oppositeStart)},oppositeEdges,true);
    op.length=3*oppositeStart;ou.length=2*oppositeStart;oi.length=oppositeIndex;
    for(const value of part.positions)op.push(value);
    for(const value of part.uvs)ou.push(value);
    for(const value of part.indices)oi.push(value+oppositeStart);
  }
  const opposite: GradedSurface = { positions: Float32Array.from([...op, ...dp]), indices: Uint32Array.from([...oi, ...di.map(i => i + op.length / 3)]), uvs: [...ou, ...du] };
  // 5. Bridge structure: a deck fascia and soffit under every bridge row, piers (a cap beam and a
  // column under each carriageway) at regular spacing, kept out of main navigation spans, and an
  // abutment at each end. Each face has both windings with its own vertices: it is drawn from
  // either side and collides from either side, like the barriers.
  const sp5: number[] = [], su5: number[] = [], si5: number[] = [];
  const quad = (a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], along: number) => {
    // a-b along the top edge, d-c along the bottom edge.
    for (let winding = 0; winding < 2; winding++) {
      const n = sp5.length / 3;
      sp5.push(...a, ...b, ...c, ...d);
      su5.push(0, along, 1, along, 1, along + 1, 0, along + 1);
      if (winding === 0) si5.push(n, n + 1, n + 3, n + 1, n + 2, n + 3); else si5.push(n, n + 3, n + 1, n + 1, n + 3, n + 2);
    }
  };
  // Deck edges (left, right) of each bridge deck in a row: twin decks across a grass median.
  type Edge = readonly [number, number, number];
  const decks = (row: Row): Array<readonly [Edge, Edge]> =>
    wide(row) ? [[outerLeft(row), oppositeInner(row)], [row.left, row.right]] : [[outerLeft(row), row.right]];
  const shift = (p: Edge, o: readonly [number, number], d: number): Edge => [p[0] + o[0] * d, p[1], p[2] + o[1] * d];
  // The slab reaches out under each deck's parapets, flush with their outer faces (half the gap at most between twin decks).
  const slabs = (row: Row): Array<readonly [Edge, Edge]> => {
    const pieces = decks(row), inner = pieces.length > 1 ? Math.min(BARRIER_WIDTH_M, row.opposite!.verge / 2) : BARRIER_WIDTH_M;
    return pieces.map(([l, r], k) => [shift(l, row.outLeft, pieces.length > 1 && k === 1 ? inner : BARRIER_WIDTH_M), shift(r, row.outRight, pieces.length > 1 && k === 0 ? inner : BARRIER_WIDTH_M)] as const);
  };
  // Abutment where a bridge meets its approach fill: a concrete block from the ground up to the
  // deck under the last metres of the approach, as wide as the deck. The embankment behind it is
  // part of the ground and falls away beside and in front of it.
  const abutment = (bridgeRow: Row, approach: Row) => {
    // Twin decks across a wide median have an abutment each, with the open median between.
    const near = decks(bridgeRow), far = decks(approach);
    if (near.length === 2 && far.length === 2 && bridgeRow.opposite!.verge > TWIN_ABUTMENT_M) near.forEach((deck, k) => abutmentUnder(deck, far[k]!, bridgeRow, approach));
    else abutmentUnder([outerLeft(bridgeRow), bridgeRow.right], [outerLeft(approach), approach.right], bridgeRow, approach);
  };
  const abutmentUnder = (deckEnd: readonly [Edge, Edge], roadEnd: readonly [Edge, Edge], bridgeRow: Row, approach: Row) => {
    const ends = ([l, r]: readonly [Edge, Edge], row: Row) => [shift(l, row.outLeft, BARRIER_WIDTH_M), shift(r, row.outRight, BARRIER_WIDTH_M)] as const;
    const [bl, br] = ends(deckEnd, bridgeRow), [al, ar] = ends(roadEnd, approach);
    const between = (p: Edge, q: Edge, t: number): Edge => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t], middle = (p: Edge, q: Edge) => between(p, q, .5);
    const grounds = [bl, br, al, ar, middle(bl, br), middle(al, ar)].map(p => ground.height(p[0], p[2])).filter((y): y is number => y !== null);
    if (!grounds.length) return;
    const foot = Math.min(...grounds) - .6, high = (p: Edge) => [p[0], p[1] - .3, p[2]], low = (p: Edge) => [p[0], foot, p[2]];
    if (Math.min(bl[1], br[1]) - .3 - foot < .5) return;
    stats.abutments++;
    // Face under the deck end, the face toward the fill, both sides and the top (the bottom is buried).
    const block = (bl: Edge, br: Edge, al: Edge, ar: Edge) => {
      quad(high(bl), high(br), low(br), low(bl), 0);
      quad(high(ar), high(al), low(al), low(ar), 0);
      quad(high(al), high(bl), low(bl), low(al), 0);
      quad(high(br), high(ar), low(ar), low(br), 0);
      quad(high(al), high(ar), high(br), high(bl), 0);
    };
    // A road that passes under the deck's last metres keeps its lanes: the wall stands on both sides of it.
    const n = 24, clear = Array.from({ length: n + 1 }, (_, i) => ![between(bl, br, i / n), between(al, ar, i / n), middle(between(bl, br, i / n), between(al, ar, i / n))].some(p => protectedBelow(p[0], p[2], bridgeRow.chainage)));
    for (let i = 0; i < n;) {
      if (!clear[i] || !clear[i + 1]) { i++; continue; }
      let j = i + 1; while (j < n && clear[j + 1]) j++;
      block(between(bl, br, i / n), between(bl, br, j / n), between(al, ar, i / n), between(al, ar, j / n)); i = j;
    }
  };
  const whole = (r: Row) => [shift(outerLeft(r), r.outLeft, BARRIER_WIDTH_M), shift(r.right, r.outRight, BARRIER_WIDTH_M)] as const;
  const slabBetween = ([plo, pro]: readonly [Edge, Edge], [l, r]: readonly [Edge, Edge], along: number) => {
    const drop = (p: readonly number[], d: number) => [p[0]!, p[1]! - d, p[2]!];
    // Fascias on both edges, from the barrier foot down to the deck's underside.
    quad(drop(pro, .3), drop(r, .3), drop(r, DECK_DEPTH_M), drop(pro, DECK_DEPTH_M), along);
    quad(drop(plo, .3), drop(l, .3), drop(l, DECK_DEPTH_M), drop(plo, DECK_DEPTH_M), along);
    // Soffit across the deck.
    quad(drop(plo, DECK_DEPTH_M), drop(pro, DECK_DEPTH_M), drop(r, DECK_DEPTH_M), drop(l, DECK_DEPTH_M), along);
  };
  // The slab runs on past the bridge's end as long as the ground there, or beside it at an angle, still lies under the
  // approach road: without it the road is a sheet seen from below.
  const hollow = ([l, r]: readonly [Edge, Edge]) => [0, .125, .25, .375, .5, .625, .75, .875, 1].some(t => { const y = ground.height(l[0] + (r[0] - l[0]) * t, l[2] + (r[2] - l[2]) * t); return y !== null && l[1] + (r[1] - l[1]) * t - y > DECK_DEPTH_M - .3; });
  const nearBridge = (s: number) => { for (let d = -APPROACH_SLAB_M; d <= APPROACH_SLAB_M; d += 4) if (s + d >= 0 && s + d <= route.length && route.sample(s + d).structure === 'bridge') return true; return false; };
  // Two directions far apart, or with ramps going down between them, have a slab each, as their bridges do.
  const parted = (row: Row) => wide(row) && (row.opposite!.verge > TWIN_ABUTMENT_M || MEDIAN_STATIONS.some(f => input.medianPavement?.(row.chainage, row.left[0] + row.outLeft[0] * row.opposite!.verge * f, row.left[2] + row.outLeft[1] * row.opposite!.verge * f, 1.2) !== undefined));
  /** A point of a slab's edge, moved in behind the verge that begins at the shoulder. */
  const within = (piece: readonly [Edge, Edge], side: 0 | 1): Edge => { const p = piece[side], q = piece[side ? 0 : 1], t = (BARRIER_WIDTH_M + .15) / (Math.hypot(q[0] - p[0], q[2] - p[2]) || 1); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]; };
  /** Holds the earth of the verge beside such a slab, which has no back: from the slab down into the ground, but not across a road. */
  const wallUnder = (a: Edge, b: Edge, i: number, side?:'east'|'west') => {
    const on=(r:Row)=>side==='east'?r.bridgeEast:side==='west'?r.bridgeWest:r.bridge;
    if (on(rows[i - 1]!) || on(rows[i]!)) return;
    const at = (t: number): Edge => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - DECK_DEPTH_M, a[2] + (b[2] - a[2]) * t], foot = (p: Edge) => [p[0], (ground.height(p[0], p[2]) ?? p[1]) - .6, p[2]] as const;
    for (let k = 0; k < 4; k++) {
      const p = at(k / 4), q = at((k + 1) / 4), m = at((k + .5) / 4), low = [foot(p), foot(q)] as const;
      if (low[0][1] < p[1] && low[1][1] < q[1] && !protectedBelow(m[0], m[2], rows[i]!.chainage)) quad(p, q, low[1], low[0], rows[i]!.chainage);
    }
  };
  const allDirectionalEnds=deckBoundaryStations(route,input.interval[0]-APPROACH_SLAB_M,input.interval[1]+APPROACH_SLAB_M);
  const nearDirectional=(s:number)=>allDirectionalEnds.some(end=>Math.abs(end-s)<=APPROACH_SLAB_M);
  const approaches = rows.map(row => { if (row.bridge || row.tunnel || nearDirectional(row.chainage) || !nearBridge(row.chainage)) return null; const pieces = parted(row) ? slabs(row) : [whole(row)]; return { pieces, low: pieces.map(hollow) }; });
  for (let i = 1; i < rows.length; i++) {
    // Also between the last open row and the next, where the ground has come up past the slab's underside, and on to the bridge itself.
    if(rows[i-1]!.directional||rows[i]!.directional)continue;
    const [a, b] = [i - 1, i].map(k => approaches[k] ?? (rows[k]!.bridge ? { pieces: slabs(rows[k]!), low: [false, false] } : null)); if (!a || !b || !a.low.concat(b.low).includes(true)) continue;
    if (a.pieces.length === b.pieces.length) a.pieces.forEach((piece, n) => { if (a.low[n] || b.low[n]) { slabBetween(piece, b.pieces[n]!, rows[i]!.chainage); for (const side of [0, 1] as const) wallUnder(within(piece, side), within(b.pieces[n]!, side), i); } }); else slabBetween(whole(rows[i - 1]!), whole(rows[i]!), rows[i]!.chainage);
  }
  const inClearSpan = (chainage: number) => (input.clearSpans ?? []).some(([from, to]) => chainage > from && chainage < to);
  const capD=1.2,capT=.8;
  const drawCap=([l,r]:readonly [Edge,Edge],level:number,tx:number,tz:number)=>{
      const cap = (p: readonly number[], along: number, down: number) => [p[0]! + tx * along, level - down, p[2]! + tz * along];
      quad(cap(l, -capT, 0), cap(r, -capT, 0), cap(r, -capT, capD), cap(l, -capT, capD), 0);
      quad(cap(r, capT, 0), cap(l, capT, 0), cap(l, capT, capD), cap(r, capT, capD), 0);
      quad(cap(l, -capT, capD), cap(r, -capT, capD), cap(r, capT, capD), cap(l, capT, capD), 0);
      quad(cap(l, capT, 0), cap(l, -capT, 0), cap(l, -capT, capD), cap(l, capT, capD), 0);
      quad(cap(r, -capT, 0), cap(r, capT, 0), cap(r, capT, capD), cap(r, -capT, capD), 0);
  };
  const drawColumn=(row:Row,c:Edge,foot:number,top:number,clearance:number,tx:number,tz:number,flared:boolean)=>{
      const a=1.1+clearance*.03,t=.7+clearance*.02;
      const corner = (across: number, along: number, y: number) => [c[0] + row.outRight[0] * across + tx * along, y, c[2] + row.outRight[1] * across + tz * along];
      const ring = [[-a, -t], [a, -t], [a, t], [-a, t]] as const;
      for (let f = 0; f < 4; f++) {
        const [a0, t0] = ring[f]!, [a1, t1] = ring[(f + 1) % 4]!;
        const shoulder = flared ? top - 7 : top;
        if (flared) {
          const scale = Math.min(2, 4.8 / a);
          quad(corner(a0 * scale, t0, top), corner(a1 * scale, t1, top), corner(a1, t1, shoulder), corner(a0, t0, shoulder), 0);
        }
        quad(corner(a0, t0, shoulder), corner(a1, t1, shoulder), corner(a1, t1, foot), corner(a0, t0, foot), 0);
      }
  };
  const singleDeck=(row:Row,side:'east'|'west'):readonly [Edge,Edge]=>side==='east'?[row.left,row.right]:[outerLeft(row),oppositeInner(row)];
  const singleSlab=(row:Row,side:'east'|'west'):readonly [Edge,Edge]=>{
    const [l,r]=singleDeck(row,side),inner=Math.min(BARRIER_WIDTH_M,row.opposite!.verge/2);
    return [shift(l,row.outLeft,side==='east'?inner:BARRIER_WIDTH_M),shift(r,row.outRight,side==='west'?inner:BARRIER_WIDTH_M)];
  };
  // Each mapped deck owns its own approach, slab, abutments and piers.
  // An east-only bridge row must never create a west deck or fill the median.
  const onSide=(row:Row|undefined,side:'east'|'west')=>!!row&&(side==='east'?row.bridgeEast:row.bridgeWest);
  for(const side of ['east','west'] as const){
    const ends=deckBoundaryStations(route,input.interval[0]-APPROACH_SLAB_M,input.interval[1]+APPROACH_SLAB_M,side);
    if(!ends.length&&!rows.some(row=>row.directional))continue;
    let start=-Infinity,last=-Infinity;
    for(let i=0;i<rows.length;i++){
      if(i%128===0)yield;
      const row=rows[i]!,before=rows[i-1],after=rows[i+1];
      if(!row.opposite)continue;
      const here=onSide(row,side),prev=onSide(before,side),next=onSide(after,side);
      if(!row.directional){start=-Infinity;}
      if(before?.opposite&&(row.directional||before.directional||ends.some(s=>Math.abs(s-row.chainage)<=APPROACH_SLAB_M))&&!(here&&prev)){
        const a=singleSlab(before,side),b=singleSlab(row,side);
        // Only exposed approaches need a slab. Their side walls hold the
        // verge, not the other direction's road or the open median.
        if(!row.tunnel&&!before.tunnel&&ends.some(s=>Math.abs(s-(row.chainage+before.chainage)/2)<=APPROACH_SLAB_M)&&(!prev&&hollow(a)||!here&&hollow(b))){
          slabBetween(a,b,row.chainage);
          for(const k of [0,1] as const)wallUnder(within(a,k),within(b,k),i,side);
        }
      }
      if(!row.directional||!here){start=-Infinity;continue;}
      if(!prev||!Number.isFinite(start)){start=row.chainage;last=row.chainage;}
      const deck=singleDeck(row,side),slab=singleSlab(row,side);
      if(before?.opposite&&!prev)abutmentUnder(deck,singleDeck(before,side),row,before);
      if(after?.opposite&&!next)abutmentUnder(deck,singleDeck(after,side),row,after);
      if(before?.opposite&&prev)slabBetween(singleSlab(before,side),slab,row.chainage);
      if(!prev||!next||row.chainage-start<PIER_SPACING_M/2||inClearSpan(row.chainage))continue;
      const tx=-row.outRight[1],tz=row.outRight[0],level=Math.min(deck[0][1],deck[1][1])-DECK_DEPTH_M;
      const centre:Edge=[(deck[0][0]+deck[1][0])/2,(deck[0][1]+deck[1][1])/2,(deck[0][2]+deck[1][2])/2];
      const foot=ground.height(centre[0],centre[2]);if(foot===null||level-foot<PIER_MIN_CLEARANCE_M)continue;
      const clearance=level-foot,a=1.1+clearance*.03,t=.7+clearance*.02;
      if(row.chainage-last<Math.min(110,Math.max(PIER_SPACING_M,clearance*1.8)))continue;
      if([[-a,-t],[-a,t],[a,-t],[a,t],[0,0],[-a,0],[a,0],[0,-t],[0,t]].some(([across,along])=>protectedBelow(centre[0]+row.outRight[0]*across!+tx*along!,centre[2]+row.outRight[1]*across!+tz*along!,row.chainage)))continue;
      last=row.chainage;stats.piers++;
      drawCap(deck,level,tx,tz);drawColumn(row,centre,foot-3.5,level-capD,clearance,tx,tz,false);
    }
  }
  let bridgeStart = -Infinity, lastPier = -Infinity;
  for (let i = 0; i < rows.length; i++) {
    if (i % 128 === 0) yield;
    const row = rows[i]!, previousRow = rows[i - 1];
    if (!row.bridge||row.directional) { bridgeStart = -Infinity; continue; }
    if (!previousRow?.bridge) { bridgeStart = row.chainage; lastPier = row.chainage; }
    const lo = outerLeft(row), ro = row.right, pieces = decks(row), next = rows[i + 1];
    // True ends of the bridge in this tile (a bridge cut by the tile's edge continues in the next).
    if (previousRow && !previousRow.bridge) abutment(row, previousRow);
    if (next && !next.bridge) abutment(row, next);
    if (previousRow?.bridge) {
      const previousSlabs = slabs(previousRow), slab = slabs(row);
      // One deck across a concrete median; two (twin bridges) across a grass one.
      const pairs = previousSlabs.length === slab.length ? slab.map((piece, k) => [previousSlabs[k]!, piece] as const) : [[whole(previousRow), whole(row)] as const];
      for (const [before, here] of pairs) slabBetween(before, here, row.chainage);
    }
    if (!previousRow?.bridge || !next?.bridge || row.chainage - bridgeStart < PIER_SPACING_M / 2 || inClearSpan(row.chainage)) continue;
    const tx = -row.outRight[1], tz = row.outRight[0];
    const deckY = Math.min(lo[1], ro[1]) - DECK_DEPTH_M;
    // The two directions can cross at different heights: each pier reaches up to its own deck.
    const under = pieces.map(([l, r]) => Math.min(l[1], r[1]) - DECK_DEPTH_M), topOf = (k: number) => pieces.length > 1 ? under[1 - k]! : deckY;
    const centres: Array<[number, number, number]> = [[(row.left[0] + ro[0]) / 2, (row.left[1] + ro[1]) / 2, (row.left[2] + ro[2]) / 2]];
    if (row.opposite) { const d = (row.opposite.inner + row.opposite.outer) / 2; centres.push([row.left[0] + row.outLeft[0] * d, row.opposite.innerY, row.left[2] + row.outLeft[1] * d]); }
    const feet = centres.map(c => ground.height(c[0], c[2]));
    if (feet.some(f => f === null || deckY - f < PIER_MIN_CLEARANCE_M)) continue;
    // A road below keeps its lanes: the pier goes to the next row that misses it.
    if (input.roadBelow && centres.some(c => [[0, 0], [2.6, 0], [-2.6, 0], [0, 2.2], [0, -2.2]].some(([across, along]) => input.roadBelow!(c[0] + row.outRight[0] * across! + tx * along!, c[2] + row.outRight[1] * across! + tz * along!, row.chainage)))) continue;
    // Taller bridges have longer spans and stouter piers.
    const clearance = deckY - Math.min(...(feet as number[]));
    if (row.chainage - lastPier < (canyonDeck(route.id, row.chainage)?.span ?? Math.min(110, Math.max(PIER_SPACING_M, clearance * 1.8)))) continue;
    lastPier = row.chainage;
    stats.piers++;
    for(const [k,piece] of pieces.entries())drawCap(piece,under[k]!,tx,tz);
    const flared = clearance > 15 && rivers[route.id]?.some(d => d.name === 'Park' && row.chainage >= d.from && row.chainage <= d.to);
    for(let k=0;k<centres.length;k++)drawColumn(row,centres[k]!,feet[k]!-3.5,topOf(k)-capD,clearance,tx,tz,!!flared);
  }
  const structure: GradedSurface = { positions: Float32Array.from(sp5), indices: Uint32Array.from(si5), uvs: su5 };
  // Counted from a round 900 m, a whole number of barrier pieces and of the joints of a tunnel's lining: far along the race the
  // graphics card can tell places only centimetres apart, and every joint was drawn frayed.
  const roundM = Math.floor(input.interval[0] / WALL_UV_M) * WALL_UV_M;
  for (const uvs of [wu, ru]) for (let i = 1; i < uvs.length; i += 2) uvs[i] = uvs[i]! - roundM;
  const barrier: GradedSurface = { positions: Float32Array.from(wp), indices: Uint32Array.from(wi), uvs: wu };
  const rail: GradedSurface = { positions: Float32Array.from(rp), indices: Uint32Array.from(ri), uvs: ru, ...(rs.length ? { solid: Uint32Array.from(rs) } : {}) };
  return { shoulder: shoulderOut, terrain: terrainOut, opposite, barrier, structure, rail, stats };
}
