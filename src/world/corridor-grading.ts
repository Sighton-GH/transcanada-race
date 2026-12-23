import type { WorldRoute } from './route';
import { openingSection, ROADSIDE_M, MEDIAN_BARRIER_WIDTH_M, MEDIAN_VERGE_M, oppositeCarriageway, UNDIVIDED_VERGE_M } from './carriageway';
import { maximumMedianGap, medianAt, outsideOpenAt, type MedianProfile } from './medians';
import { roadRows, rowPoint, type RoadMeshSample } from './road-surface';
import { railRunSteps, type RailRow } from './median-rails';
import { appendTunnelLining, type LiningRow, tunnelSpanAt, tunnelSpans } from './tunnel-lining';

/** A surface in tile-anchored coordinates: local position = vertex + anchor. */
export interface GradedSurface { positions: Float32Array; indices: Uint32Array; uvs: number[] }
export interface CorridorGradingInput {
  route: WorldRoute;
  anchor: Readonly<{ x: number; y: number; z: number }>;
  interval: readonly [number, number];
  shoulder: Readonly<GradedSurface>;
  terrain: Readonly<GradedSurface>;
  /** Terrain near the coast is never cut below the sea surface (local metres). */
  waterLevelLocal?: number;
  /** Where to model the other direction's carriageway beyond the median barrier. */
  opposite?: (chainage: number) => boolean;
  /** Where a ramp leaves or joins (side 1: right of travel, 0: left): no outside skirt or guardrail there. */
  openings?: (chainage: number, side: 0 | 1) => boolean;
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
const undividedTest = (undivided: Undivided | undefined) => typeof undivided === 'function' ? undivided : () => undivided === true;
/** Share of the divided cross-section at a chainage (WorldRoute.dividedShare where the leg is divided in places). */
const sectionShare = (route: WorldRoute, undivided: Undivided | undefined): ((chainage: number) => number) =>
{
  const test = undividedTest(undivided), share = typeof route.dividedShare === 'function' ? (chainage: number) => route.dividedShare(chainage) : () => 1;
  return chainage => test(chainage) ? 0 : share(chainage);
};
export interface CorridorGradingResult {
  shoulder: GradedSurface;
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
  stats: { rows: number; loweredTerrainVertices: number; skirtRows: number; medianBarrierRows: number; outsideBarrierRows: number; oppositeRows: number; piers: number; tunnelRows: number;
    /** Closed ends of barrier runs, and bridge-end abutments. */
    barrierEnds: number; abutments: number;
    /** Rows with a grass (or narrow transition) median strip between the carriageways, and rows with a parapet on the other deck's inside edge (twin bridges). */
    medianStripRows: number; railRows: number; twinParapetRows: number };
}

/** Lateral stations (m beyond the shoulder edge) of the earthwork skirt. */
export const SKIRT_STATIONS_M = [0, 2.5, 6, 11, 17, 24] as const;
export const FILL_SLOPE = 1 / 3;
export const CUT_SLOPE = 1 / 2;
/** Terrain within this distance of the shoulder edge is brought below the road. */
export const GRADED_BENCH_M = 32;
export const ROAD_CLEARANCE_M = .35;
export const BARRIER_HEIGHT_M = .9;
export const BARRIER_WIDTH_M = MEDIAN_BARRIER_WIDTH_M;
/** Outward crossfall of the opposite carriageway's pavement. */
export const OPPOSITE_CROSSFALL = .02;
/** An outside guardrail is placed where the ground drops more than this beside the shoulder. */
export const GUARDRAIL_DROP_M = 3;
/** Depth of a bridge deck (slab and girders) below the pavement edge. */
export const DECK_DEPTH_M = 1.8;
/** Shortest pier spacing along a bridge (taller bridges space them further, up to 110 m),
 * and the smallest clearance under the deck that gets piers. */
export const PIER_SPACING_M = 42;
export const PIER_MIN_CLEARANCE_M = 2.5;
/** Grass median strip: stations across it (fractions of its width) and how far each sags below
 * the line between the two verges, as a share of the swale depth (a rounded V). */
export const MEDIAN_STATIONS = [0, .12, .3, .5, .7, .88, 1] as const;
export const MEDIAN_SAG = [0, .3, .8, 1, .8, .3, 0] as const;

interface Row {
  chainage: number; left: [number, number, number]; right: [number, number, number]; outLeft: [number, number]; outRight: [number, number]; bridge: boolean; tunnel: boolean;
  /** Opposite carriageway beyond the median: distances out from `left` and heights, and the median between. */
  opposite?: { verge: number; inner: number; outer: number; edge: number; innerY: number; outerY: number; edgeY: number; median: MedianProfile };
}
/** A median wider than the concrete barrier's: the two decks of a bridge stand apart (twin bridges). */
const wide = (row: Row) => !!row.opposite && row.opposite.median.barrier !== 'concrete';

function terrainCutBounds(route: WorldRoute, middle: number, radius: number) {
  const lower = middle - radius, upper = middle + radius;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxWidth = 0;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1]!, b = route.points[i]!;
    if (b.chainage < lower) continue;
    if (a.chainage > upper) break;
    minX = Math.min(minX, a.x, b.x); maxX = Math.max(maxX, a.x, b.x);
    minZ = Math.min(minZ, a.z, b.z); maxZ = Math.max(maxZ, a.z, b.z);
    maxWidth = Math.max(maxWidth, a.width, b.width);
  }
  if (maxWidth === 0) return undefined;
  // A projection stays inside the selected segments' bounds. Include the
  // opposite verge across the widest median on this route.
  const oppositeReach = -oppositeCarriageway(maxWidth, maximumMedianGap(route.id)).vergeOuterM;
  const padding = Math.max(maxWidth / 2 + ROADSIDE_M, oppositeReach) + GRADED_BENCH_M + 80 + .001;
  return { minX: minX - padding, maxX: maxX + padding, minZ: minZ - padding, maxZ: maxZ + padding };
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
export function corridorStrips(input: { route: WorldRoute; anchor: Readonly<{ x: number; y: number; z: number }>; interval: readonly [number, number]; road: Float32Array; shoulder: Float32Array; undivided?: Undivided }): { road: GradedSurface; shoulder: GradedSurface } | null {
  const { route, anchor } = input, [start, end] = input.interval, source = roadRows(route.source), all = roadRows(route);
  const range = (rows: readonly RoadMeshSample[]) => {
    const first = rows.findIndex(row => Math.abs(row.chainage - start) < 1e-6);
    let last = first;
    while (last >= 0 && last < rows.length && rows[last]!.chainage < end - 1e-6) last++;
    return first < 0 || last >= rows.length || Math.abs(rows[last]!.chainage - end) > 1e-6 ? null : rows.slice(start === 0 ? 0 : first, last + 1);
  };
  const baked = range(source), rows = range(all);
  if (!baked || !rows || input.road.length !== baked.length * 6 || input.shoulder.length !== baked.length * 6) return null;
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
  return {
    road: strip(input.road, row => { const c = section(row); return [c.pavedLeftM, c.pavedRightM]; }, (across, along) => [across / 3, along / 3]),
    // Gravel is laid in ground coordinates: along the road, a narrow verge would show one streak of the texture for ever.
    shoulder: strip(input.shoulder, row => { const c = section(row); return [c.vergeLeftM, c.vergeRightM]; }, (_, __, p) => [p[0], p[2]]),
  };
}

/** The source packages estimate earthworks: the road strip floats on a 30 m terrain grid,
 * so a car could leave the shoulder and drop under the deck, and terrain could cover the
 * road in cuts. This grades a corridor the way a highway is built: terrain near the road
 * is cut below the pavement, a skirt slopes from each shoulder edge down (fill) or up
 * (cut) to the ground, a concrete barrier runs along the median side, and a concrete
 * barrier lines the outside on bridges and high fills (both in their own surface). Everything is derived from the loaded
 * route and the tile's own meshes, so adjacent tiles grade the same way. */
export function gradeCorridor(input: CorridorGradingInput): CorridorGradingResult {
  const steps = corridorGradingSteps(input);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** Keeps partially graded geometry private while callers give the browser time to render. */
export function* corridorGradingSteps(input: CorridorGradingInput): Generator<void, CorridorGradingResult> {
  const { route, anchor, shoulder, terrain } = input;
  const stats = { rows: 0, loweredTerrainVertices: 0, skirtRows: 0, medianBarrierRows: 0, outsideBarrierRows: 0, oppositeRows: 0, piers: 0, tunnelRows: 0, barrierEnds: 0, abutments: 0, medianStripRows: 0, railRows: 0, twinParapetRows: 0 };
  const medianOf = input.median ?? ((chainage: number) => medianAt(route.id, chainage));
  const outsideOpen = input.outsideOpen ?? ((chainage: number) => outsideOpenAt(route.id, chainage));
  const undividedAt = undividedTest(input.undivided), lined = input.undivided !== undefined && input.undivided !== false;
  const share = sectionShare(route, input.undivided), sectionOf = (width: number, chainage: number) => openingSection(width, share(chainage));
  const spans = lined ? tunnelSpans(route) : [], inTunnel = (chainage: number) => !!tunnelSpanAt(spans, chainage);
  const none: GradedSurface = { positions: new Float32Array(), indices: new Uint32Array(), uvs: [] };
  const copy = (s: Readonly<GradedSurface>): GradedSurface => ({ positions: new Float32Array(s.positions), indices: new Uint32Array(s.indices), uvs: [...s.uvs] });
  const sp = shoulder.positions;
  if (sp.length % 6 !== 0 || sp.length < 12 || terrain.positions.length < 9) return { shoulder: copy(shoulder), terrain: copy(terrain), opposite: none, barrier: none, structure: none, rail: none, stats };
  const [start, end] = input.interval, middle = (start + end) / 2, radius = (end - start) / 2 + 400;

  // Shoulder rows are left/right vertex pairs. Orient each pair against the travel direction.
  const rows: Row[] = [];
  const count = sp.length / 6;
  for (let i = 0; i < count; i++) {
    if (i % 128 === 0) yield;
    let a: [number, number, number] = [sp[i * 6]!, sp[i * 6 + 1]!, sp[i * 6 + 2]!];
    let b: [number, number, number] = [sp[i * 6 + 3]!, sp[i * 6 + 4]!, sp[i * 6 + 5]!];
    const mx = (a[0] + b[0]) / 2 + anchor.x, mz = (a[2] + b[2]) / 2 + anchor.z;
    const projection = route.project(mx, mz, middle, radius);
    const heading = projection.sample.heading, rx = Math.cos(heading), rz = -Math.sin(heading);
    if ((b[0] - a[0]) * rx + (b[2] - a[2]) * rz < 0) [a, b] = [b, a];
    const span = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const ox = (b[0] - a[0]) / span, oz = (b[2] - a[2]) / span;
    const row: Row = { chainage: projection.chainage, left: a, right: b, outLeft: [-ox, -oz], outRight: [ox, oz], bridge: projection.sample.structure === 'bridge', tunnel: inTunnel(projection.chainage) };
    if (input.opposite?.(projection.chainage)) {
      const median = medianOf(projection.chainage);
      const c = sectionOf(projection.sample.width, projection.chainage), o = oppositeCarriageway(projection.sample.width, median.gapM);
      const inner = c.vergeLeftM - o.pavedInnerM, outer = c.vergeLeftM - o.pavedOuterM, edge = c.vergeLeftM - o.vergeOuterM;
      const innerY = a[1], outerY = a[1] - OPPOSITE_CROSSFALL * (outer - inner);
      // The other direction's inside verge starts this far out from ours (the barrier's width across a concrete median).
      row.opposite = { verge: inner - MEDIAN_VERGE_M, inner, outer, edge, innerY, outerY, edgeY: outerY - .05, median };
    }
    rows.push(row);
  }
  rows.sort((x, y) => x.chainage - y.chainage);
  stats.rows = rows.length;
  const roadHeightAt = (chainage: number) => {
    // Pavement height from the tile's own shoulder rows; beyond them, follow the route.
    const sample = route.sample(Math.max(0, Math.min(route.length, chainage))).y;
    const delta = (row: Row) => (row.left[1] + row.right[1]) / 2 + anchor.y - route.sample(Math.max(0, Math.min(route.length, row.chainage))).y;
    if (chainage <= rows[0]!.chainage) return sample + delta(rows[0]!) - anchor.y;
    if (chainage >= rows.at(-1)!.chainage) return sample + delta(rows.at(-1)!) - anchor.y;
    let low = 0, high = rows.length - 1;
    while (high - low > 1) { const mid = (low + high) >> 1; if (rows[mid]!.chainage <= chainage) low = mid; else high = mid; }
    const r0 = rows[low]!, r1 = rows[high]!, t = (chainage - r0.chainage) / Math.max(1e-6, r1.chainage - r0.chainage);
    return sample + delta(r0) + (delta(r1) - delta(r0)) * t - anchor.y;
  };

  // 1. Cut terrain below the pavement across a bench, then at a cut slope beyond it.
  const graded = copy(terrain), tp = graded.positions;
  const waterFloor = input.waterLevelLocal === undefined ? -Infinity : input.waterLevelLocal + .3 - anchor.y;
  // Custom median profiles can extend the opposite verge arbitrarily far.
  const bounds = input.opposite && input.median ? undefined : terrainCutBounds(route, middle, radius);
  for (let v = 0; v < tp.length; v += 3) {
    if (v % (128 * 3) === 0) yield;
    const x = tp[v]! + anchor.x, z = tp[v + 2]! + anchor.z;
    if (bounds && Number.isFinite(x) && Number.isFinite(z) &&
        (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ)) continue;
    const projection = route.project(x, z, middle, radius);
    // Over a lined tunnel the terrain stays closed (the hillside above the lining).
    if (inTunnel(projection.chainage)) continue;
    const section = sectionOf(projection.sample.width, projection.chainage);
    const divided = !!input.opposite?.(projection.chainage), median = divided ? medianOf(projection.chainage) : undefined;
    const leftReach = divided ? -oppositeCarriageway(projection.sample.width, median!.gapM).vergeOuterM : -section.vergeLeftM;
    const half = projection.lateral >= 0 ? section.vergeRightM : leftReach;
    if (projection.distance > half + GRADED_BENCH_M + 80) continue;
    // Under a sunken grass median the ground goes below the swale, so the swale is what shows.
    const swale = projection.lateral < 0 && projection.distance <= half ? median?.swaleDepthM ?? 0 : 0;
    const cap = roadHeightAt(projection.chainage) - ROAD_CLEARANCE_M - swale + Math.max(0, projection.distance - half - GRADED_BENCH_M) * CUT_SLOPE;
    const y = tp[v + 1]!;
    if (y <= cap) continue;
    const lowered = Math.max(cap, Math.min(y, waterFloor));
    if (lowered < y) { tp[v + 1] = lowered; stats.loweredTerrainVertices++; }
  }
  yield;
  const ground = new TriangleGrid(tp, graded.indices);
  const uvAt = fitUv(terrain.positions, terrain.uvs);

  // 2. Earthwork skirts appended to the terrain surface (same material and collision).
  const skirtPositions: number[] = [], skirtUvs: number[] = [], skirtIndices: number[] = [];
  const base = tp.length / 3, ring = SKIRT_STATIONS_M.length;
  const dropBeside: number[][] = [[], []];
  const skirtRowIndex: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (i % 128 === 0) yield;
    const row = rows[i]!;
    if (row.bridge || row.tunnel) { skirtRowIndex.push(-1); dropBeside[0]!.push(Infinity); dropBeside[1]!.push(Infinity); continue; }
    skirtRowIndex.push((skirtPositions.length / 3) / (ring * 2));
    const leftEdge: [number, number, number] = row.opposite ? [row.left[0] + row.outLeft[0] * row.opposite.edge, row.opposite.edgeY, row.left[2] + row.outLeft[1] * row.opposite.edge] : row.left;
    for (const [side, edge, out] of [[0, leftEdge, row.outLeft], [1, row.right, row.outRight]] as const) {
      let previous = edge[1];
      for (let k = 0; k < ring; k++) {
        const d = SKIRT_STATIONS_M[k]!, x = edge[0] + out[0] * d, z = edge[2] + out[1] * d;
        const groundY = ground.height(x, z) ?? previous;
        let y = edge[1];
        if (k > 0) {
          y = groundY < edge[1] ? Math.max(groundY - .15, edge[1] - FILL_SLOPE * d) : Math.min(groundY - .15, edge[1] + CUT_SLOPE * d);
          if (k === ring - 1) y = groundY - .4;
        }
        if (k === 2) dropBeside[side]!.push(edge[1] - groundY);
        previous = groundY;
        skirtPositions.push(x, y, z);
        const [u, w] = uvAt(x, z); skirtUvs.push(u, w);
      }
    }
  }
  const open = (row: Row, side: 0 | 1) => (side === 1 || !!row.opposite) && !!input.openings?.(row.chainage, side);
  for (let i = 1; i < rows.length; i++) {
    if (i % 128 === 0) yield;
    const a = skirtRowIndex[i - 1]!, b = skirtRowIndex[i]!;
    if (a < 0 || b < 0) continue;
    for (let side = 0; side < 2; side++) for (let k = 1; k < ring; k++) {
      if (open(rows[i - 1]!, side as 0 | 1) || open(rows[i]!, side as 0 | 1)) continue;
      const p0 = base + a * ring * 2 + side * ring + k - 1, p1 = p0 + 1;
      const q0 = base + b * ring * 2 + side * ring + k - 1, q1 = q0 + 1;
      // Upward-facing triangles on both sides of travel.
      if (side === 1) skirtIndices.push(p0, q0, p1, p1, q0, q1); else skirtIndices.push(p0, p1, q0, p1, q1, q0);
    }
  }
  stats.skirtRows = skirtRowIndex.filter(i => i >= 0).length;
  // Grass median between the carriageways (terrain material, collides): from our inside verge
  // edge across to the other direction's, sunk into a shallow swale; a flat strip where a
  // narrowing median meets the concrete barrier. Bridges leave the gap between twin decks open.
  let previousStrip = -1;
  for (let i = 0; i < rows.length; i++) {
    if (i % 128 === 0) yield;
    const row = rows[i]!;
    const o = row.opposite;
    if (!o || row.bridge || row.tunnel || o.verge <= MEDIAN_BARRIER_WIDTH_M + .05) { previousStrip = -1; continue; }
    stats.medianStripRows++;
    const at = base + skirtPositions.length / 3, y0 = row.left[1], y1 = o.innerY - .02;
    for (let k = 0; k < MEDIAN_STATIONS.length; k++) {
      const f = MEDIAN_STATIONS[k]!, d = o.verge * f, x = row.left[0] + row.outLeft[0] * d, z = row.left[2] + row.outLeft[1] * d;
      skirtPositions.push(x, y0 + (y1 - y0) * f - o.median.swaleDepthM * MEDIAN_SAG[k]!, z);
      const [u, w] = uvAt(x, z); skirtUvs.push(u, w);
    }
    if (previousStrip >= 0) for (let k = 1; k < MEDIAN_STATIONS.length; k++) {
      const p0 = previousStrip + k - 1, p1 = p0 + 1, q0 = at + k - 1, q1 = q0 + 1;
      // Upward-facing on the left of travel (as the left skirt).
      skirtIndices.push(p0, p1, q0, p1, q1, q0);
    }
    previousStrip = at;
  }
  const terrainOut: GradedSurface = {
    positions: Float32Array.from([...tp, ...skirtPositions]),
    indices: Uint32Array.from([...graded.indices, ...skirtIndices]),
    uvs: [...graded.uvs, ...skirtUvs],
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
  type Foot = { edge: readonly [number, number, number]; o: readonly [number, number] } | null;
  const oppositeInner = (row: Row): [number, number, number] => [row.left[0] + row.outLeft[0] * row.opposite!.verge, row.opposite!.innerY - .02, row.left[2] + row.outLeft[1] * row.opposite!.verge];
  const outerLeft = (row: Row): [number, number, number] => row.opposite ? [row.left[0] + row.outLeft[0] * row.opposite.edge, row.opposite.edgeY, row.left[2] + row.outLeft[1] * row.opposite.edge] : row.left;
  const lines: Array<{ count: 'median' | 'outside' | 'twin'; foot: (row: Row, i: number) => Foot }> = [
    { count: 'median', foot: row => !row.tunnel && !undividedAt(row.chainage) && (!row.opposite || !wide(row) || row.bridge) ? { edge: row.left, o: row.outLeft } : null },
    { count: 'outside', foot: (row, i) => !row.tunnel && (row.bridge || (dropBeside[1]![i]! > GUARDRAIL_DROP_M && !outsideOpen(row.chainage))) && !open(row, 1) ? { edge: row.right, o: row.outRight } : null },
    // On two-way undivided road the left edge is an outside edge too: parapets on bridges, guardrail on high fills.
    { count: 'outside', foot: (row, i) => !row.tunnel && undividedAt(row.chainage) && (row.bridge || (dropBeside[0]![i]! > GUARDRAIL_DROP_M && !outsideOpen(row.chainage))) && !open(row, 1) ? { edge: row.left, o: row.outLeft } : null },
    // Twin bridges: a parapet on the other deck's inside edge too, facing across the gap.
    { count: 'twin', foot: row => !row.tunnel && row.bridge && wide(row) ? { edge: oppositeInner(row), o: row.outRight } : null },
    // The other carriageway's bridge deck has a parapet on its outside edge, as ours does.
    { count: 'outside', foot: row => !row.tunnel && row.bridge && !!row.opposite && !open(row, 0) ? { edge: outerLeft(row), o: row.outLeft } : null },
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
    type RunEnd = { corners: Profile; chainage: number } | null;
    let previous = -1, first: RunEnd = null as RunEnd, last: RunEnd = null as RunEnd;
    const finish = () => {
      if (first && last && last.chainage > first.chainage) { closeEnd(first.corners, first.chainage); closeEnd(last.corners, last.chainage); }
      first = last = null;
    };
    for (let i = 0; i < rows.length; i++) {
      if (i % 128 === 0) yield;
      const row = rows[i]!, foot = line.foot(row, i);
      if (!foot) { previous = -1; finish(); continue; }
      if (line.count === 'median') stats.medianBarrierRows++; else if (line.count === 'outside') stats.outsideBarrierRows++; else stats.twinParapetRows++;
      const { edge, o } = foot, at = wp.length / 3;
      const footY = edge[1] - .3;
      const corners = [
        [edge[0], footY, edge[2]], [edge[0], edge[1] + BARRIER_HEIGHT_M, edge[2]],
        [edge[0] + o[0] * BARRIER_WIDTH_M, edge[1] + BARRIER_HEIGHT_M, edge[2] + o[1] * BARRIER_WIDTH_M],
        [edge[0] + o[0] * BARRIER_WIDTH_M, footY, edge[2] + o[1] * BARRIER_WIDTH_M],
      ] as const;
      if (previous < 0) first = { corners, chainage: row.chainage };
      last = { corners, chainage: row.chainage };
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
  const rp: number[] = [], ru: number[] = [], ri: number[] = [];
  let run: RailRow[] = [], runKind: 'cable' | 'w-beam' | null = null;
  for (const row of rows) {
    const o = row.opposite, kind = o && !row.bridge && !row.tunnel && (o.median.barrier === 'cable' || o.median.barrier === 'w-beam') ? o.median.barrier : null;
    if (kind !== runKind) {
      if (runKind) yield* railRunSteps(runKind, run, rp, ru, ri);
      run = [];
      runKind = kind;
    }
    if (!kind) continue;
    stats.railRows++;
    const d = o!.verge / 2, y0 = row.left[1], y1 = o!.innerY - .02;
    run.push({ chainage: row.chainage, base: [row.left[0] + row.outLeft[0] * d, (y0 + y1) / 2 - o!.median.swaleDepthM, row.left[2] + row.outLeft[1] * d], across: row.outLeft });
  }
  if (runKind) yield* railRunSteps(runKind, run, rp, ru, ri);
  // Tunnel linings and portals, in the barrier surface (concrete; collides from both sides).
  if (lined) {
    const liningRows: LiningRow[] = [];
    for (const row of rows) {
      if (!row.tunnel) continue;
      stats.tunnelRows++;
      const half = Math.hypot(row.right[0] - row.left[0], row.right[2] - row.left[2]) / 2 - UNDIVIDED_VERGE_M;
      const [first, last] = tunnelSpanAt(spans, row.chainage)!;
      const portal = Math.abs(row.chainage - first) < .5 ? -1 : Math.abs(row.chainage - last) < .5 ? 1 : undefined;
      liningRows.push({ chainage: row.chainage, centre: [(row.left[0] + row.right[0]) / 2, (row.left[1] + row.right[1]) / 2, (row.left[2] + row.right[2]) / 2],
        right: row.outRight, halfSpanM: half, ...(portal ? { portal } : {}) });
    }
    appendTunnelLining(liningRows, wp, wu, wi);
  }
  // 4. Opposite carriageway: pavement (for the road surface) and its two gravel verges
  // (appended to the shoulder surface). Its bridge parapet is one of the barrier lines (3.);
  // it has no guardrail on high fills.
  const op: number[] = [], ou: number[] = [], oi: number[] = [];
  const at = (row: Row, d: number, y: number) => [row.left[0] + row.outLeft[0] * d, y, row.left[2] + row.outLeft[1] * d];
  let previousRow: Row | undefined;
  for (let i = 0; i < rows.length; i++) {
    if (i % 128 === 0) yield;
    const row = rows[i]!;
    const o = row.opposite;
    if (!o) { previousRow = undefined; continue; }
    stats.oppositeRows++;
    const width = o.outer - o.inner, n = op.length / 3;
    op.push(...at(row, o.inner, o.innerY), ...at(row, o.outer, o.outerY));
    ou.push(0, row.chainage / 3, width / 3, row.chainage / 3);
    const v = shoulderBase + bp.length / 3;
    bp.push(...at(row, o.verge, o.innerY - .02), ...at(row, o.inner, o.innerY - .005), ...at(row, o.outer, o.outerY - .005), ...at(row, o.edge, o.edgeY));
    bu.push(0, row.chainage, .3, row.chainage, 0, row.chainage, 1, row.chainage);
    if (previousRow) {
      // Upward-facing on the left of travel (same winding as the left skirt).
      oi.push(n - 2, n - 1, n, n - 1, n + 1, n);
      bi.push(v - 4, v - 3, v, v - 3, v + 1, v, v - 2, v - 1, v + 2, v - 1, v + 3, v + 2);
    }
    previousRow = row;
  }
  const shoulderOut: GradedSurface = {
    positions: Float32Array.from([...out.positions, ...bp]),
    indices: Uint32Array.from([...out.indices, ...bi]),
    uvs: [...out.uvs, ...bu],
  };
  const opposite: GradedSurface = { positions: Float32Array.from(op), indices: Uint32Array.from(oi), uvs: ou };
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
  // deck under the last metres of the approach, as wide as the deck, and wing walls under the
  // fill's slopes closing its end. Without them the space under that road, and the open end of
  // the fill, would be seen (and driven) into from under the bridge.
  const abutment = (bridgeRow: Row, approach: Row, approachIndex: number) => {
    const ends = (row: Row) => [shift(outerLeft(row), row.outLeft, BARRIER_WIDTH_M), shift(row.right, row.outRight, BARRIER_WIDTH_M)] as const;
    const [bl, br] = ends(bridgeRow), [al, ar] = ends(approach);
    const middle = (p: Edge, q: Edge): Edge => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    const grounds = [bl, br, al, ar, middle(bl, br), middle(al, ar)].map(p => ground.height(p[0], p[2])).filter((y): y is number => y !== null);
    if (!grounds.length) return;
    const foot = Math.min(...grounds) - .6, high = (p: Edge) => [p[0], p[1] - .3, p[2]], low = (p: Edge) => [p[0], foot, p[2]];
    if (Math.min(bl[1], br[1]) - .3 - foot < .5) return;
    stats.abutments++;
    // Face under the deck end, the face toward the fill, both sides and the top (the bottom is buried).
    quad(high(bl), high(br), low(br), low(bl), 0);
    quad(high(ar), high(al), low(al), low(ar), 0);
    quad(high(al), high(bl), low(bl), low(al), 0);
    quad(high(br), high(ar), low(ar), low(br), 0);
    quad(high(al), high(ar), high(br), high(bl), 0);
    const column = skirtRowIndex[approachIndex]!;
    if (column < 0) return;
    for (let side = 0; side < 2; side++) {
      const station = (k: number): Edge => { const v = (column * ring * 2 + side * ring + k) * 3; return [skirtPositions[v]!, skirtPositions[v + 1]!, skirtPositions[v + 2]!]; };
      for (let k = 1; k < ring; k++) {
        const p = station(k - 1), q = station(k), gp = ground.height(p[0], p[2]), gq = ground.height(q[0], q[2]);
        // Only where the slope is a fill standing above the ground; the top edge tucks just under the fill.
        if (gp === null || gq === null || Math.max(p[1] - gp, q[1] - gq) < .1) continue;
        quad([p[0], p[1] - .05, p[2]], [q[0], q[1] - .05, q[2]], [q[0], Math.min(q[1] - .05, gq - .4), q[2]], [p[0], Math.min(p[1] - .05, gp - .4), p[2]], 0);
      }
    }
  };
  const inClearSpan = (chainage: number) => (input.clearSpans ?? []).some(([from, to]) => chainage > from && chainage < to);
  let bridgeStart = -Infinity, lastPier = -Infinity;
  for (let i = 0; i < rows.length; i++) {
    if (i % 128 === 0) yield;
    const row = rows[i]!, previousRow = rows[i - 1];
    if (!row.bridge) { bridgeStart = -Infinity; continue; }
    if (!previousRow?.bridge) { bridgeStart = row.chainage; lastPier = row.chainage; }
    const lo = outerLeft(row), ro = row.right, pieces = decks(row), next = rows[i + 1];
    // True ends of the bridge in this tile (a bridge cut by the tile's edge continues in the next).
    if (previousRow && !previousRow.bridge) abutment(row, previousRow, i - 1);
    if (next && !next.bridge) abutment(row, next, i + 1);
    if (previousRow?.bridge) {
      const previousSlabs = slabs(previousRow), slab = slabs(row), drop = (p: readonly number[], d: number) => [p[0]!, p[1]! - d, p[2]!];
      // One deck across a concrete median; two (twin bridges) across a grass one.
      const whole = (r: Row) => [shift(outerLeft(r), r.outLeft, BARRIER_WIDTH_M), shift(r.right, r.outRight, BARRIER_WIDTH_M)] as const;
      const pairs = previousSlabs.length === slab.length ? slab.map((piece, k) => [previousSlabs[k]!, piece] as const) : [[whole(previousRow), whole(row)] as const];
      for (const [[plo, pro], [l, r]] of pairs) {
        // Fascias on both edges, from the barrier foot down to the deck's underside.
        quad(drop(pro, .3), drop(r, .3), drop(r, DECK_DEPTH_M), drop(pro, DECK_DEPTH_M), row.chainage);
        quad(drop(plo, .3), drop(l, .3), drop(l, DECK_DEPTH_M), drop(plo, DECK_DEPTH_M), row.chainage);
        // Soffit across the deck.
        quad(drop(plo, DECK_DEPTH_M), drop(pro, DECK_DEPTH_M), drop(r, DECK_DEPTH_M), drop(l, DECK_DEPTH_M), row.chainage);
      }
    }
    if (!previousRow?.bridge || !next?.bridge || row.chainage - bridgeStart < PIER_SPACING_M / 2 || inClearSpan(row.chainage)) continue;
    const tx = -row.outRight[1], tz = row.outRight[0];
    const deckY = Math.min(lo[1], ro[1]) - DECK_DEPTH_M;
    const centres: Array<[number, number, number]> = [[(row.left[0] + ro[0]) / 2, (row.left[1] + ro[1]) / 2, (row.left[2] + ro[2]) / 2]];
    if (row.opposite) { const d = (row.opposite.inner + row.opposite.outer) / 2; centres.push([row.left[0] + row.outLeft[0] * d, row.opposite.innerY, row.left[2] + row.outLeft[1] * d]); }
    const feet = centres.map(c => ground.height(c[0], c[2]));
    if (feet.some(f => f === null || deckY - f < PIER_MIN_CLEARANCE_M)) continue;
    // Taller bridges have longer spans and stouter piers.
    const clearance = deckY - Math.min(...(feet as number[]));
    if (row.chainage - lastPier < Math.min(110, Math.max(PIER_SPACING_M, clearance * 1.8))) continue;
    lastPier = row.chainage;
    stats.piers++;
    // Cap beam across each deck, 1.2 m deep and 1.6 m thick.
    const capT = .8, capD = 1.2;
    const cap = (p: readonly number[], along: number, down: number) => [p[0]! + tx * along, deckY - down, p[2]! + tz * along];
    for (const [l, r] of pieces) {
      quad(cap(l, -capT, 0), cap(r, -capT, 0), cap(r, -capT, capD), cap(l, -capT, capD), 0);
      quad(cap(r, capT, 0), cap(l, capT, 0), cap(l, capT, capD), cap(r, capT, capD), 0);
      quad(cap(l, -capT, capD), cap(r, -capT, capD), cap(r, capT, capD), cap(l, capT, capD), 0);
      quad(cap(l, capT, 0), cap(l, -capT, 0), cap(l, -capT, capD), cap(l, capT, capD), 0);
      quad(cap(r, -capT, 0), cap(r, capT, 0), cap(r, capT, capD), cap(r, -capT, capD), 0);
    }
    // A column under each carriageway, 2.2 m across and 1.4 m along, into the ground.
    for (let k = 0; k < centres.length; k++) {
      const c = centres[k]!, foot = feet[k]! - 3.5, top = deckY - capD, a = 1.1 + clearance * .03, t = .7 + clearance * .02;
      const corner = (across: number, along: number, y: number) => [c[0] + row.outRight[0] * across + tx * along, y, c[2] + row.outRight[1] * across + tz * along];
      const ring = [[-a, -t], [a, -t], [a, t], [-a, t]] as const;
      for (let f = 0; f < 4; f++) {
        const [a0, t0] = ring[f]!, [a1, t1] = ring[(f + 1) % 4]!;
        quad(corner(a0, t0, top), corner(a1, t1, top), corner(a1, t1, foot), corner(a0, t0, foot), 0);
      }
    }
  }
  const structure: GradedSurface = { positions: Float32Array.from(sp5), indices: Uint32Array.from(si5), uvs: su5 };
  const barrier: GradedSurface = { positions: Float32Array.from(wp), indices: Uint32Array.from(wi), uvs: wu };
  const rail: GradedSurface = { positions: Float32Array.from(rp), indices: Uint32Array.from(ri), uvs: ru };
  return { shoulder: shoulderOut, terrain: terrainOut, opposite, barrier, structure, rail, stats };
}
