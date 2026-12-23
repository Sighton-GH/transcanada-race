/**
 * Interchanges and overpasses along a corridor: exit and entry ramps with their tapers,
 * parallel lanes and painted gores, and the crossroad that bridges the highway with its
 * deck, parapets, median pier and abutments.
 *
 * The data comes from the corridor file (tools/corridor/<name>.json, `interchanges`), via
 * the generated module. Positions are worked out in route coordinates: chainage s along
 * the highway and lateral offset d (positive to the right of travel). A ramp attaches to
 * the outside edge of one carriageway: the route's own ('with', on the right) or the
 * mirrored other direction ('against', on the left). Every number here is derived from
 * the route and the corridor file alone, so neighbouring streamed tiles build matching
 * pieces of the same ramp, and the same geometry is used for drawing and collision.
 *
 * Simplified on purpose (and labelled as modelled in the data): the crossroad meets the
 * highway at a right angle, ramps are single-lane diamond ramps that meet the crossroad
 * in a plain T, and the crossroad slopes back down to highway level beyond the ramps.
 */
import type { WorldRoute } from './route';
import { crossSection } from './carriageway';
import { medianAt, oppositeAt } from './medians';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import { SurfaceSampler } from './surface-sampler';
import type { InterchangeDefaults, InterchangeSpec, RampCarriageway, RampSpec } from './corridor-spec';
import { HOPE_HIGHWAY_1_CORRIDOR } from './generated/hope-highway-1';

export const RAMP_LANE_M = 3.6;
/** Paved shoulder on the inside (left of travel) and outside of a ramp lane. */
export const RAMP_INSIDE_SHOULDER_M = 1;
export const RAMP_OUTSIDE_SHOULDER_M = 2.5;
/** Gap between the through carriageway's pavement and the ramp's pavement at the physical gore nose. */
export const NOSE_GAP_M = 3;
/** Outward fall of ramp pavement. */
export const RAMP_CROSSFALL = .01;
/** Opening divergence of a ramp from the through lanes (1 in 20). */
export const RAMP_DIVERGENCE = 1 / 20;
/** Ramp pavement continues this far into the crossroad, tucked just under it. */
export const RAMP_TERMINAL_OVERLAP_M = 4;
export const CROSSROAD_LANE_M = 3.6;
export const CROSSROAD_SHOULDER_M = 1.5;
export const CROSSROAD_CROWN = .02;
export const PARAPET_WIDTH_M = .5;
export const PARAPET_HEIGHT_M = .9;
/** Abutment faces stand this far outside each carriageway's verge. */
export const ABUTMENT_SETBACK_M = 8;
/** Longest grade on the crossroad approaches. */
export const CROSSROAD_GRADE = .05;
/** Median pier: columns standing on the concrete median barrier. */
export const PIER_COLUMN_ACROSS_M = .7;
export const PIER_COLUMN_ALONG_M = 1;
/** The shoulder strip of the baked tiles sits this far above the route line (the road is ROAD_SURFACE_RISE_M). */
export const SHOULDER_SURFACE_RISE_M = .04;
/** Outward fall of the mirrored other carriageway (as corridor-grading.ts builds it). */
const OPPOSITE_FALL = .02;
const MARKING_LIFT_M = .02;
const LINE_HALF_WIDTH_M = .05;
/** Continuity line beside an auxiliary lane, as the BC pavement marking manual has it: 200 mm wide, 3 m line and 3 m gap. */
export const LANE_DROP_DASH_M = 3, LANE_DROP_PERIOD_M = 6, LANE_DROP_HALF_WIDTH_M = .1;
/** Terrain within this distance of ramp or crossroad pavement is cut below it. */
export const INTERCHANGE_BENCH_M = 20;
const CLEARANCE_BELOW_PAVEMENT_M = .35;
const SKIRT_FRACTIONS = [0, .1, .25, .45, .7, 1] as const;
const SKIRT_WIDTH_M = 20;
const FILL_SLOPE = 1 / 2, CUT_SLOPE = 1 / 2;

export type Vec = [number, number, number];
/** A mesh in tile-anchored coordinates (local position = vertex + anchor). */
export interface TileSurface { positions: Float32Array; indices: Uint32Array; uvs: number[] }

interface Frame { x: number; y: number; z: number; tx: number; tz: number; nx: number; nz: number; width: number }
/** Route frame with a heading smoothed over 16 m, so offsets of 50 m stay smooth on chorded curves. */
export function frameAt(route: WorldRoute, s: number): Frame {
  const p = route.sample(s), a = route.sample(s - 8), b = route.sample(s + 8);
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, tx = dx / l, tz = dz / l;
  return { x: p.x, y: p.y, z: p.z, tx, tz, nx: tz, nz: -tx, width: p.width };
}

/** Outside edge of one carriageway at a chainage: lane edge line, paved edge, verge edge (all lateral offsets), outward sign and pavement height at the paved edge. */
export interface CarriagewayEdge { line: number; paved: number; verge: number; sign: 1 | -1; height: number }
/** The single place that knows where each carriageway's outside edge is; keep it in step with corridor-grading.ts. */
export function carriagewayEdge(route: WorldRoute, s: number, carriageway: RampCarriageway, frame = frameAt(route, s)): CarriagewayEdge {
  const c = crossSection(frame.width);
  if (carriageway === 'with') return { line: c.rightEdgeM, paved: c.pavedRightM, verge: c.vergeRightM, sign: 1, height: frame.y + ROAD_SURFACE_RISE_M };
  const o = oppositeAt(route, s, frame.width);
  return {
    line: o.centreM - c.rightEdgeM, paved: o.pavedOuterM, verge: o.vergeOuterM, sign: -1,
    height: frame.y + SHOULDER_SURFACE_RISE_M - OPPOSITE_FALL * (o.pavedInnerM - o.pavedOuterM),
  };
}

const smoothstep = (u: number) => { const t = Math.max(0, Math.min(1, u)); return t * t * (3 - 2 * t); };
/** Ramp climb profile: parabolic vertical curves over the first and last fifth, a constant grade between (peak 1.25x the average grade). */
const VERTICAL_CURVE = .2;
const climbProfile = (u: number) => {
  const t = Math.max(0, Math.min(1, u)), b = VERTICAL_CURVE, k = 2 * b * (1 - b);
  return t < b ? t * t / k : t > 1 - b ? 1 - (1 - t) * (1 - t) / k : (t - b / 2) / (1 - b);
};

export interface RampPlan {
  spec: RampSpec;
  /** +1 when the crossroad lies at larger chainage than the gore. */
  toward: 1 | -1;
  /** q runs from the start of the taper (negative) through the gore (0) to the terminal. */
  qStart: number; qParallel: number; qNose: number; qEnd: number; qLast: number;
  /** Inside edge of the ramp lane at the terminal, outward from the through lanes' edge line. */
  terminalM: number;
  /** Climb added on top of the carriageway edge height at the terminal. */
  riseM: number;
  /** Chainage range the ramp occupies. */
  fromM: number; toM: number;
  /** Gaps the ramp's pavement crosses between the edge line and its outside, for lookups. */
  sLimit: number;
}
export interface InterchangePlan {
  spec: InterchangeSpec;
  ramps: RampPlan[];
  /** Crossroad centreline: origin, direction across the highway (the route's right normal) and along it. */
  crossroad: {
    s: number; ox: number; oz: number; nx: number; nz: number; tx: number; tz: number;
    /** Deck surface at the centreline over the highway, and the underside of the girders. */
    deckY: number; undersideY: number; halfPavedM: number; lanes: number;
    /** Highest highway pavement under the deck. */
    highwayY: number;
    /** Abutment faces and the ends of the level part and of the approaches (lateral offsets). */
    abutmentLeft: number; abutmentRight: number; levelLeft: number; levelRight: number; endLeft: number; endRight: number;
    /** Where the approaches return to: highway height at the crossing. */
    groundY: number;
    /** Lateral offsets of ramp mouths on each side of the crossroad (-1: smaller chainage side). */
    mouths: Array<{ r: number; side: 1 | -1 }>;
    /** Median pier, when the other carriageway is drawn. */
    pierM: number | null;
  };
  fromM: number; toM: number;
}

/** Ramp lane inside edge, outward from the edge line, as a function of q beyond the gore. */
function laneInside(plan: RampPlan, q: number): number {
  if (q <= 0) return 0;
  const u = Math.min(1, q / plan.qEnd), m0 = RAMP_DIVERGENCE * plan.qEnd / plan.terminalM;
  // Cubic Hermite: leaves at RAMP_DIVERGENCE and arrives parallel to the highway.
  return plan.terminalM * ((3 * u * u - 2 * u * u * u) + m0 * (u * u * u - 2 * u * u + u));
}
function laneOutside(plan: RampPlan, q: number): number {
  if (q < plan.qParallel) return RAMP_LANE_M * Math.max(0, (q - plan.qStart) / (plan.qParallel - plan.qStart));
  return laneInside(plan, q) + RAMP_LANE_M;
}

/** Interchange plans for a route (cached). Only the Hope Highway 1 corridor carries interchanges so far. */
const planCache = new WeakMap<WorldRoute, InterchangePlan[]>();
export function interchangePlans(route: WorldRoute, specs?: readonly InterchangeSpec[], defaults?: InterchangeDefaults): InterchangePlan[] {
  if (!specs) {
    const cached = planCache.get(route);
    if (cached) return cached;
  }
  const corridor = HOPE_HIGHWAY_1_CORRIDOR;
  const list = specs ?? (route.id === corridor.routeId ? corridor.interchanges ?? [] : []);
  const d = defaults ?? corridor.interchangeDefaults;
  const plans = d ? list.filter(spec => spec.chainageM > 0 && spec.chainageM < route.length).map(spec => planInterchange(route, spec, d)) : [];
  if (!specs) planCache.set(route, plans);
  return plans;
}

function planInterchange(route: WorldRoute, spec: InterchangeSpec, d: InterchangeDefaults): InterchangePlan {
  const sx = spec.chainageM, f = frameAt(route, sx);
  const halfPavedM = d.crossroadLanes * CROSSROAD_LANE_M / 2 + CROSSROAD_SHOULDER_M;
  let highwayY = -Infinity;
  for (let s = sx - halfPavedM - 4; s <= sx + halfPavedM + 4; s += 2) highwayY = Math.max(highwayY, frameAt(route, s).y + ROAD_SURFACE_RISE_M);
  const undersideY = highwayY + d.clearanceM, deckY = undersideY + d.deckDepthM + CROSSROAD_CROWN * halfPavedM;
  const edgeDeckY = deckY - CROSSROAD_CROWN * halfPavedM;
  const ramps: RampPlan[] = spec.ramps.map(rs => {
    const toward = (sx > rs.goreM ? 1 : -1) as 1 | -1;
    const parallel = rs.parallelM ?? (rs.kind === 'off' ? d.decelParallelM : d.accelParallelM);
    const qEnd = Math.abs(sx - rs.goreM) - halfPavedM - 1;
    const plan: RampPlan = { spec: rs, toward, qStart: -(parallel + d.taperM), qParallel: -parallel, qNose: 0, qEnd, qLast: qEnd + RAMP_TERMINAL_OVERLAP_M, terminalM: d.terminalOffsetM, riseM: 0, fromM: 0, toM: 0, sLimit: 0 };
    // Physical nose: where the ramp's pavement has pulled NOSE_GAP_M clear of the carriageway's.
    const pin = RAMP_PIN_M;
    let lo = 0, hi = qEnd;
    for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (laneInside(plan, mid) - RAMP_INSIDE_SHOULDER_M - pin < NOSE_GAP_M) lo = mid; else hi = mid; }
    plan.qNose = hi;
    const sEnd = rs.goreM + toward * qEnd, edge = carriagewayEdge(route, sEnd, rs.carriageway);
    const centre = laneInside(plan, qEnd) + RAMP_LANE_M / 2;
    // The ramp centre meets the crossroad edge 2 cm low, so the crossroad lies on top.
    plan.riseM = edgeDeckY - .02 - edge.height + RAMP_CROSSFALL * (centre - pin);
    const a = rs.goreM + toward * plan.qStart, b = rs.goreM + toward * plan.qLast;
    plan.fromM = Math.min(a, b); plan.toM = Math.max(a, b);
    return plan;
  });
  const c = crossSection(f.width), o = oppositeAt(route, sx, f.width);
  const opposite = route.hasOppositeCarriageway(sx);
  const abutmentRight = c.vergeRightM + ABUTMENT_SETBACK_M, abutmentLeft = (opposite ? o.vergeOuterM : c.vergeLeftM) - ABUTMENT_SETBACK_M;
  const mouths = ramps.map(r => {
    const e = carriagewayEdge(route, sx, r.spec.carriageway, f);
    return { r: e.line + e.sign * (r.terminalM + RAMP_LANE_M / 2), side: (-r.toward) as 1 | -1 };
  });
  const reach = (sign: 1 | -1) => Math.max(sign > 0 ? abutmentRight : -abutmentLeft, ...mouths.filter(m => Math.sign(m.r) === sign).map(m => Math.abs(m.r) + RAMP_LANE_M / 2 + RAMP_OUTSIDE_SHOULDER_M)) + 15;
  const levelRight = reach(1), levelLeft = -reach(-1);
  const groundY = f.y + ROAD_SURFACE_RISE_M, run = Math.max(0, edgeDeckY - groundY) / CROSSROAD_GRADE + 40;
  const crossroad = {
    s: sx, ox: f.x, oz: f.z, nx: f.nx, nz: f.nz, tx: f.tx, tz: f.tz, deckY, undersideY, halfPavedM, lanes: d.crossroadLanes, highwayY,
    abutmentLeft, abutmentRight, levelLeft, levelRight, endLeft: levelLeft - run, endRight: levelRight + run, groundY, mouths,
    // On the concrete barrier, or in the middle of a grass median.
    pierM: opposite ? c.pavedLeftM - medianAt(route.id, sx).gapM / 2 : null,
  };
  const fromM = Math.min(sx - halfPavedM - 25, ...ramps.map(r => r.fromM)), toM = Math.max(sx + halfPavedM + 25, ...ramps.map(r => r.toM));
  return { spec, ramps, crossroad, fromM, toM };
}

/** Distance from a carriageway's edge line to its outside paved edge (the full outside shoulder). */
const RAMP_PIN_M = crossSection(9.2).pavedRightM - crossSection(9.2).rightEdgeM;

/** Crossroad surface height along its centreline at lateral offset r. */
export function crossroadCentreY(plan: InterchangePlan, r: number): number {
  const x = plan.crossroad, low = x.groundY + CROSSROAD_CROWN * x.halfPavedM;
  const fall = (beyond: number, run: number) => x.deckY + (low - x.deckY) * smoothstep(beyond / run);
  if (r > x.levelRight) return fall(r - x.levelRight, x.endRight - x.levelRight - 25);
  if (r < x.levelLeft) return fall(x.levelLeft - r, x.levelLeft - x.endLeft - 25);
  return x.deckY;
}

/** One cross-section row of a ramp: chainage, q, the ribbon's inside/outside offsets and lane lines (outward from the edge line). */
export interface RampRow { s: number; q: number; inside: number; outside: number; laneIn: number; laneOut: number; edge: CarriagewayEdge; frame: Frame; climb: number }
export function rampRow(route: WorldRoute, ramp: RampPlan, q: number, beforeNose: boolean): RampRow {
  const s = ramp.spec.goreM + ramp.toward * q, frame = frameAt(route, s), edge = carriagewayEdge(route, s, ramp.spec.carriageway, frame);
  const qq = Math.min(q, ramp.qEnd);
  const laneIn = laneInside(ramp, qq), laneOut = laneOutside(ramp, qq);
  const inside = beforeNose ? RAMP_PIN_M : laneIn - RAMP_INSIDE_SHOULDER_M;
  const outside = Math.max(RAMP_PIN_M, laneOut + RAMP_OUTSIDE_SHOULDER_M);
  const climb = q <= ramp.qNose ? 0 : ramp.riseM * climbProfile((qq - ramp.qNose) / (ramp.qEnd - ramp.qNose));
  return { s, q, inside, outside, laneIn, laneOut, edge, frame, climb };
}
/** World point and pavement height at outward distance w from the edge line on a ramp row. */
export function rampPoint(row: RampRow, w: number, lift = 0): Vec {
  const d = row.edge.line + row.edge.sign * w;
  return [row.frame.x + row.frame.nx * d, row.edge.height + row.climb - RAMP_CROSSFALL * (w - RAMP_PIN_M) + lift, row.frame.z + row.frame.nz * d];
}

/** q values of a ramp's rows inside [from, to] chainage, on a fixed 3 m grid plus its key points. */
function rampQs(ramp: RampPlan, from: number, to: number, lo: number, hi: number): number[] {
  const qa = ramp.toward * (from - ramp.spec.goreM), qb = ramp.toward * (to - ramp.spec.goreM);
  const a = Math.max(lo, Math.min(qa, qb)), b = Math.min(hi, Math.max(qa, qb));
  if (b - a < 1e-6) return [];
  const qs = [a, b];
  for (let q = Math.ceil(a / 3) * 3; q < b; q += 3) qs.push(q);
  for (const q of [ramp.qParallel, 0, ramp.qNose, ramp.qEnd]) if (q > a && q < b) qs.push(q);
  return [...new Set(qs.map(q => Math.round(q * 1e6) / 1e6))].sort((x, y) => x - y).filter((q, i, all) => i === 0 || q - all[i - 1]! > .05);
}

/** Mesh accumulator in tile-anchored coordinates. */
export class MeshBuilder {
  positions: number[] = []; indices: number[] = []; uvs: number[] = [];
  constructor(private anchor: Readonly<{ x: number; y: number; z: number }>) {}
  vertex(p: Vec, u = 0, v = 0): number { this.positions.push(p[0] - this.anchor.x, p[1] - this.anchor.y, p[2] - this.anchor.z); this.uvs.push(u, v); return this.positions.length / 3 - 1; }
  /** Triangle facing upward (for nearly flat surfaces) whatever the order given. */
  up(a: number, b: number, c: number): void {
    const p = this.positions, ax = p[a * 3]!, az = p[a * 3 + 2]!;
    const y = (p[b * 3 + 2]! - az) * (p[c * 3]! - ax) - (p[b * 3]! - ax) * (p[c * 3 + 2]! - az);
    if (Math.abs(y) < 1e-9) return;
    this.indices.push(a, y > 0 ? b : c, y > 0 ? c : b);
  }
  /** Quad facing away from `centre` (for walls and box faces). */
  face(corners: [Vec, Vec, Vec, Vec], centre: Vec): void {
    const [a, b, c] = corners, n = cross(sub(b, a), sub(c, a)), mid = corners.reduce<Vec>((m, p) => [m[0] + p[0] / 4, m[1] + p[1] / 4, m[2] + p[2] / 4], [0, 0, 0]);
    const flip = dot(n, sub(mid, centre)) < 0;
    const ids = corners.map(p => this.vertex(p));
    const [i0, i1, i2, i3] = ids as [number, number, number, number];
    if (flip) this.indices.push(i0, i2, i1, i0, i3, i2); else this.indices.push(i0, i1, i2, i0, i2, i3);
  }
  /** Box from 8 corners: bottom 4 then top 4, each in order around. Skips faces listed. */
  box(c: Vec[], skip: { top?: boolean; bottom?: boolean } = {}): void {
    const centre = c.reduce<Vec>((m, p) => [m[0] + p[0] / 8, m[1] + p[1] / 8, m[2] + p[2] / 8], [0, 0, 0]);
    if (!skip.bottom) this.face([c[0]!, c[1]!, c[2]!, c[3]!], centre);
    if (!skip.top) this.face([c[4]!, c[5]!, c[6]!, c[7]!], centre);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.face([c[i]!, c[j]!, c[j + 4]!, c[i + 4]!], centre); }
  }
  surface(): TileSurface { return { positions: Float32Array.from(this.positions), indices: Uint32Array.from(this.indices), uvs: this.uvs }; }
}
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** One painted ribbon of an interchange, tile-anchored: rows across the line, v in metres along it. */
export interface InterchangePaint { colour: 'white' | 'yellow'; rows: Array<{ left: Vec; right: Vec; v: number }> }
/** Collects the painted ribbons of one colour. The render drapes them on the pavement (src/render/marking-drape.ts). */
class Pen {
  constructor(private anchor: Readonly<{ x: number; y: number; z: number }>, private colour: InterchangePaint['colour'], private out: InterchangePaint[]) {}
  line(points: readonly Vec[], halfWidth: number): void {
    if (points.length < 2) return;
    const rows: InterchangePaint['rows'] = [];
    let v = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[Math.max(0, i - 1)]!, b = points[Math.min(points.length - 1, i + 1)]!, p = points[i]!;
      const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, nx = dz / l * halfWidth, nz = -dx / l * halfWidth;
      if (i > 0) v += Math.hypot(p[0] - points[i - 1]![0], p[2] - points[i - 1]![2]);
      const local = (x: number, z: number): Vec => [x - this.anchor.x, p[1] - this.anchor.y, z - this.anchor.z];
      rows.push({ left: local(p[0] - nx, p[2] - nz), right: local(p[0] + nx, p[2] + nz), v });
    }
    this.out.push({ colour: this.colour, rows });
  }
}

/** Painted line along a polyline of points (already lifted). */
function paintLine(pen: Pen, points: readonly Vec[], halfWidth = LINE_HALF_WIDTH_M): void { pen.line(points, halfWidth); }

/** Pieces of the interchanges that fall in one streamed tile. */
export interface InterchangeTile {
  /** Ramp, gore and crossroad pavement, appended to the tile's road surface. */
  road: TileSurface;
  /** Earthwork slopes beside ramps and crossroad approaches, appended to the terrain. */
  skirts: TileSurface;
  /** Concrete: bridge deck, parapets, median pier, abutments. Collides. */
  structure: TileSurface;
  /** Ramp, gore, lane-drop and crossroad paint, to drape on the tile's pavement. */
  paint: InterchangePaint[];
  stats: { ramps: number; crossroads: number; rampRows: number };
}

export interface InterchangeTileInput {
  route: WorldRoute;
  anchor: Readonly<{ x: number; y: number; z: number }>;
  interval: readonly [number, number];
  /** Graded terrain of the tile (tile-anchored), used for slope toes and abutment footings. */
  terrain?: { positions: ArrayLike<number>; indices: ArrayLike<number> };
  plans?: readonly InterchangePlan[];
}

/** Builds the interchange pieces whose chainage falls in [start, end) of a tile. */
export function buildInterchangeTile(input: InterchangeTileInput): InterchangeTile {
  const { route, anchor } = input, [start, end] = input.interval;
  const plans = (input.plans ?? interchangePlans(route)).filter(p => p.toM >= start && p.fromM <= end);
  const road = new MeshBuilder(anchor), skirts = new MeshBuilder(anchor), structure = new MeshBuilder(anchor), paint: InterchangePaint[] = [], white = new Pen(anchor, 'white', paint), yellow = new Pen(anchor, 'yellow', paint);
  const stats = { ramps: 0, crossroads: 0, rampRows: 0 };
  const ground = input.terrain && input.terrain.positions.length >= 9 ? new SurfaceSampler([input.terrain], 32) : null;
  const groundAt = (x: number, z: number) => { const h = ground?.sampleHeight(x - anchor.x, z - anchor.z); return h === undefined ? undefined : h + anchor.y; };
  const skirt = (edge: Vec, out: [number, number], width: number, last: boolean[]) => {
    // One skirt column: from a pavement edge out and down (fill) or up (cut) to the ground.
    const column: number[] = [];
    let previous = edge[1];
    for (let k = 0; k < SKIRT_FRACTIONS.length; k++) {
      const dist = SKIRT_FRACTIONS[k]! * width, x = edge[0] + out[0] * dist, z = edge[2] + out[1] * dist;
      const g = groundAt(x, z) ?? previous;
      let y = edge[1];
      if (k > 0) {
        y = g < edge[1] ? Math.max(g - .15, edge[1] - FILL_SLOPE * dist) : Math.min(g - .15, edge[1] + CUT_SLOPE * dist);
        if (k === SKIRT_FRACTIONS.length - 1) y = Math.min(y, g - .4);
      }
      previous = g;
      column.push(skirts.vertex([x, y, z], x / 600, z / 600));
    }
    last.push(true);
    return column;
  };
  const joinColumns = (a: number[] | null, b: number[] | null) => {
    if (!a || !b) return;
    for (let k = 1; k < a.length; k++) { skirts.up(a[k - 1]!, b[k - 1]!, a[k]!); skirts.up(a[k]!, b[k - 1]!, b[k]!); }
  };
  const flat = (a: Vec, b: Vec): [number, number] => { const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };

  for (const plan of plans) {
    for (const ramp of plan.ramps) {
      if (ramp.toM < start || ramp.fromM > end) continue;
      stats.ramps++;
      for (const [lo, hi, before] of [[ramp.qStart, ramp.qNose, true], [ramp.qNose, ramp.qLast, false]] as const) {
        const qs = rampQs(ramp, start, end, lo, hi);
        let prev: { i: number; o: number; inner: number[] | null; outer: number[] | null } | null = null;
        for (const q of qs) {
          const row = rampRow(route, ramp, q, before);
          if (row.outside - row.inside < .02) { prev = null; continue; }
          stats.rampRows++;
          const pi = rampPoint(row, row.inside), po = rampPoint(row, row.outside);
          // At the gore the inside edge is the carriageway's own paved edge; keep it at that height.
          const i = road.vertex(pi, row.inside / 3, row.s / 3), o = road.vertex(po, row.outside / 3, row.s / 3);
          const out = flat(pi, po), back: [number, number] = [-out[0], -out[1]];
          const outer = q >= ramp.qEnd - .01 ? null : skirt(po, out, SKIRT_WIDTH_M, []);
          // Inside slope only once the ramp has left the carriageway, and only as wide as the gap.
          const room = row.inside - (row.edge.verge - row.edge.line) * row.edge.sign * row.edge.sign - .3;
          const inner = !before && q < ramp.qEnd - .01 && room > 1 ? skirt(pi, back, Math.min(SKIRT_WIDTH_M, room), []) : null;
          if (prev) {
            road.up(prev.i, prev.o, o); road.up(prev.i, o, i);
            joinColumns(prev.outer, outer); joinColumns(prev.inner, inner);
          }
          prev = { i, o, inner, outer };
        }
      }
      paintRamp(route, ramp, start, end, white, yellow);
    }
    const x = plan.crossroad;
    if (x.s >= start && x.s < end) {
      stats.crossroads++;
      buildCrossroad(plan, road, skirts, structure, white, yellow, groundAt, skirt, joinColumns);
    }
  }
  return { road: road.surface(), skirts: skirts.surface(), structure: structure.surface(), paint, stats };
}

function paintRamp(route: WorldRoute, ramp: RampPlan, start: number, end: number, white: Pen, yellow: Pen): void {
  const line = (lo: number, hi: number, w: (row: RampRow) => number, mesh: Pen, before = false) => {
    const qs = rampQs(ramp, start, end, lo, hi);
    paintLine(mesh, qs.map(q => { const row = rampRow(route, ramp, q, before); return rampPoint(row, w(row), MARKING_LIFT_M); }));
  };
  // Outside edge line of the auxiliary lane and ramp, from the start of the taper to the crossroad.
  line(ramp.qStart, ramp.qEnd, row => row.laneOut, white, true);
  // Inside lane line: white across the gore, then the ramp's yellow left edge line.
  line(0, ramp.qNose, row => row.laneIn, white, true);
  line(ramp.qNose, ramp.qEnd, row => row.laneIn, yellow);
  // Lane drop: along the full-width auxiliary lane the through lanes' solid edge line gives
  // way (edgeLineBreaks) to a wide continuity line, 3 m of paint every 6 m, phased from the gore
  // (where the auxiliary lanes are is modelled; see docs/DATA-PROVENANCE.md).
  {
    const qa = ramp.toward * (start - ramp.spec.goreM), qb = ramp.toward * (end - ramp.spec.goreM), lo = Math.min(qa, qb), hi = Math.max(qa, qb);
    for (let q = -LANE_DROP_PERIOD_M; q - LANE_DROP_DASH_M >= ramp.qParallel - 1e-6; q -= LANE_DROP_PERIOD_M) {
      const mid = q - LANE_DROP_DASH_M / 2;
      if (mid < lo || mid >= hi) continue;
      paintLine(white, [q - LANE_DROP_DASH_M, mid, q].map(qq => rampPoint(rampRow(route, ramp, qq, true), 0, MARKING_LIFT_M)), LANE_DROP_HALF_WIDTH_M);
    }
  }
  // Gore: diagonal white stripes between the through lanes' edge line and the ramp lane, every 9 m.
  const qa = ramp.toward * (start - ramp.spec.goreM), qb = ramp.toward * (end - ramp.spec.goreM), lo = Math.min(qa, qb), hi = Math.max(qa, qb);
  for (let q = 9; q < ramp.qNose - 4; q += 9) {
    if (q < lo || q >= hi) continue;
    const a = rampRow(route, ramp, q, true), b = rampRow(route, ramp, q + 4, true);
    if (a.laneIn < .8) continue;
    const from = rampPoint(a, .25, MARKING_LIFT_M), to = rampPoint(b, b.laneIn - .25, MARKING_LIFT_M);
    paintLine(white, [from, to], .2);
  }
}

type GroundAt = (x: number, z: number) => number | undefined;
type Skirt = (edge: Vec, out: [number, number], width: number, last: boolean[]) => number[];
function buildCrossroad(plan: InterchangePlan, road: MeshBuilder, skirts: MeshBuilder, structure: MeshBuilder, white: Pen, yellow: Pen, groundAt: GroundAt, skirt: Skirt, joinColumns: (a: number[] | null, b: number[] | null) => void): void {
  const x = plan.crossroad, h = x.halfPavedM;
  const at = (r: number, o: number, y: number): Vec => [x.ox + x.nx * r + x.tx * o, y, x.oz + x.nz * r + x.tz * o];
  const surfaceY = (r: number, o: number) => crossroadCentreY(plan, r) - CROSSROAD_CROWN * Math.abs(o);
  const onBridge = (r: number) => r >= x.abutmentLeft - .01 && r <= x.abutmentRight + .01;
  const rs: number[] = [];
  for (let r = Math.ceil(x.endLeft / 4) * 4; r < x.endRight; r += 4) rs.push(r);
  rs.push(x.endLeft, x.endRight, x.abutmentLeft, x.abutmentRight, x.levelLeft, x.levelRight);
  const rows = [...new Set(rs.map(r => Math.round(r * 1000) / 1000))].sort((a, b) => a - b);
  // Pavement with a crown: three vertices a row.
  let prev: number[] | null = null, prevSkirts: [number[] | null, number[] | null] = [null, null];
  for (const r of rows) {
    const ids = [-h, 0, h].map(o => road.vertex(at(r, o, surfaceY(r, o)), o / 3, r / 3));
    if (prev) for (let k = 0; k < 2; k++) { road.up(prev[k]!, prev[k + 1]!, ids[k + 1]!); road.up(prev[k]!, ids[k + 1]!, ids[k]!); }
    prev = ids;
    // Approach fills: earth slopes from both edges (the bridge has parapets and open space below instead).
    const columns: [number[] | null, number[] | null] = onBridge(r) && r > x.abutmentLeft + .01 && r < x.abutmentRight - .01 ? [null, null]
      : [skirt(at(r, -h, surfaceY(r, -h)), [-x.tx, -x.tz], SKIRT_WIDTH_M, []), skirt(at(r, h, surfaceY(r, h)), [x.tx, x.tz], SKIRT_WIDTH_M, [])];
    joinColumns(prevSkirts[0], columns[0]); joinColumns(prevSkirts[1], columns[1]);
    prevSkirts = columns;
  }
  // Markings: yellow double centre line, white edge lines broken at the ramp mouths.
  const along = (from: number, to: number, o: number) => {
    const pts: Vec[] = [];
    for (const r of rows) if (r >= from && r <= to) pts.push(at(r, o, surfaceY(r, o) + MARKING_LIFT_M));
    return pts;
  };
  for (const o of [-.15, .15]) paintLine(yellow, along(x.endLeft + 2, x.endRight - 2, o), .06);
  const edgeLine = x.lanes * CROSSROAD_LANE_M / 2;
  for (const side of [-1, 1] as const) {
    const gaps = x.mouths.filter(m => m.side === side).map(m => [m.r - RAMP_LANE_M / 2 - RAMP_OUTSIDE_SHOULDER_M, m.r + RAMP_LANE_M / 2 + RAMP_INSIDE_SHOULDER_M].sort((a, b) => a - b) as [number, number]).sort((a, b) => a[0] - b[0]);
    let from = x.endLeft + 2;
    for (const [a, b] of [...gaps, [x.endRight - 2, Infinity] as [number, number]]) {
      if (a > from) paintLine(white, along(from, a, side * edgeLine));
      from = Math.max(from, b);
    }
  }
  // Bridge: deck slab and girders, parapets, abutments, median pier.
  const half = h + PARAPET_WIDTH_M, yu = x.undersideY, lip = x.deckY - CROSSROAD_CROWN * h;
  const box = (r0: number, r1: number, o0: number, o1: number, y0: (r: number, o: number) => number, y1: (r: number, o: number) => number, skip: { top?: boolean; bottom?: boolean } = {}) => {
    const corners: Vec[] = [];
    for (const y of [y0, y1]) for (const [r, o] of [[r0, o0], [r1, o0], [r1, o1], [r0, o1]] as const) corners.push(at(r, o, y(r, o)));
    structure.box(corners, skip);
  };
  // Deck: girders under the pavement; its top is covered by the road surface.
  box(x.abutmentLeft, x.abutmentRight, -half, half, () => yu, (r, o) => surfaceY(r, Math.min(h, Math.abs(o))) - .05, { top: true });
  for (const side of [-1, 1] as const) box(x.abutmentLeft, x.abutmentRight, side * h, side * half, () => lip - .05, () => lip + PARAPET_HEIGHT_M, { bottom: true });
  // Abutments: closed concrete faces from the footing up to the girders, a little wider than the deck.
  for (const [r0, r1] of [[x.abutmentLeft - 1.2, x.abutmentLeft], [x.abutmentRight, x.abutmentRight + 1.2]] as const) {
    const foot = Math.min(...[-half - 2, 0, half + 2].map(o => { const p = at((r0 + r1) / 2, o, 0); return groundAt(p[0], p[2]) ?? x.highwayY; })) - .6;
    box(r0, r1, -half - 2, half + 2, () => foot, () => yu);
    // Wing walls: close the ends of the approach fill beside the deck, so the fill is not seen
    // open end-on from the highway. Each wall's top follows the fill slope down from the
    // pavement edge until it meets the ground.
    const [w0, w1] = r0 < 0 ? [r1 - .6, r1 + .03] : [r0 - .03, r0 + .6];
    const reach = Math.min(SKIRT_WIDTH_M, Math.max(0, lip - foot) / FILL_SLOPE);
    const top = (_r: number, o: number) => Math.max(foot + .3, lip + .1 - FILL_SLOPE * Math.max(0, Math.abs(o) - h));
    if (reach > 2) for (const side of [-1, 1] as const) {
      const o0 = side * h, o1 = side * (h + reach);
      box(w0, w1, Math.min(o0, o1), Math.max(o0, o1), () => foot, top);
    }
  }
  // Median pier: three columns on the barrier carry the girders over both carriageways.
  if (x.pierM !== null) {
    const p0 = x.pierM - PIER_COLUMN_ACROSS_M / 2, p1 = x.pierM + PIER_COLUMN_ACROSS_M / 2;
    for (const o of [-(half - 1.2), 0, half - 1.2]) box(p0, p1, o - PIER_COLUMN_ALONG_M / 2, o + PIER_COLUMN_ALONG_M / 2, () => x.highwayY - .4, () => yu + .01, { bottom: true });
  }
}

/**
 * Chainage spans where a carriageway's own solid edge line gives way to the dotted lane-drop
 * line beside a full-width auxiliary lane (from the end of the taper to the gore).
 * `mirrored` names the modelled other carriageway's edge line.
 */
export function edgeLineBreaks(route: WorldRoute, plans: readonly InterchangePlan[] = interchangePlans(route)): Array<{ mirrored: boolean; fromM: number; toM: number }> {
  return plans.flatMap(p => p.ramps.map(r => {
    const a = r.spec.goreM + r.toward * r.qParallel, b = r.spec.goreM;
    return { mirrored: r.spec.carriageway === 'against', fromM: Math.min(a, b), toM: Math.max(a, b) };
  }));
}

/** Where an interchange occupies the ground beside the highway (for keeping trees off ramps and fills). */
export function insideInterchangeArea(route: WorldRoute, chainage: number, lateral: number, margin = 12): boolean {
  for (const plan of interchangePlans(route)) {
    if (chainage < plan.fromM - margin || chainage > plan.toM + margin) continue;
    const x = plan.crossroad;
    if (Math.abs(chainage - x.s) < x.halfPavedM + SKIRT_WIDTH_M + margin && lateral > x.endLeft - margin && lateral < x.endRight + margin) return true;
    for (const ramp of plan.ramps) {
      if (chainage < ramp.fromM - margin || chainage > ramp.toM + margin) continue;
      const q = Math.max(ramp.qStart, Math.min(ramp.qLast, ramp.toward * (chainage - ramp.spec.goreM)));
      const row = rampRow(route, ramp, q, q < ramp.qNose), w = (lateral - row.edge.line) * row.edge.sign;
      if (w > -1 && w < row.outside + SKIRT_WIDTH_M + margin) return true;
    }
  }
  return false;
}

/** True on ramp or crossroad pavement (route coordinates), for on-road checks. */
export function onInterchangePavement(route: WorldRoute, chainage: number, lateral: number): boolean {
  for (const plan of interchangePlans(route)) {
    if (chainage < plan.fromM - 2 || chainage > plan.toM + 2) continue;
    const x = plan.crossroad;
    if (Math.abs(chainage - x.s) <= x.halfPavedM + .5 && lateral >= x.endLeft && lateral <= x.endRight) return true;
    for (const ramp of plan.ramps) {
      const q = ramp.toward * (chainage - ramp.spec.goreM);
      if (q < ramp.qStart || q > ramp.qLast) continue;
      const row = rampRow(route, ramp, q, q < ramp.qNose), w = (lateral - row.edge.line) * row.edge.sign;
      if (w >= Math.min(0, row.inside) - .2 && w <= row.outside + .2) return true;
    }
  }
  return false;
}

/** Ramp and crossroad pavement as line segments with heights, for cutting terrain below them. */
interface Footprint { ax: number; az: number; bx: number; bz: number; ay: number; by: number; half: number }
function footprints(route: WorldRoute, plans: readonly InterchangePlan[]): Footprint[] {
  const list: Footprint[] = [];
  for (const plan of plans) {
    for (const ramp of plan.ramps) {
      let prev: { x: number; z: number; y: number; half: number } | null = null;
      for (let q = Math.max(0, ramp.qNose - 30); q <= ramp.qLast; q += 6) {
        const row = rampRow(route, ramp, q, false), mid = (row.inside + row.outside) / 2, p = rampPoint(row, mid);
        const cur = { x: p[0], z: p[2], y: Math.min(rampPoint(row, row.inside)[1], rampPoint(row, row.outside)[1]), half: (row.outside - row.inside) / 2 };
        if (prev) list.push({ ax: prev.x, az: prev.z, bx: cur.x, bz: cur.z, ay: prev.y, by: cur.y, half: Math.min(prev.half, cur.half) });
        prev = cur;
      }
    }
    const x = plan.crossroad;
    let prev: { x: number; z: number; y: number } | null = null;
    for (let r = x.endLeft; r <= x.endRight + 1e-6; r += 6) {
      const cur = { x: x.ox + x.nx * r, z: x.oz + x.nz * r, y: crossroadCentreY(plan, r) - CROSSROAD_CROWN * x.halfPavedM };
      if (prev) list.push({ ax: prev.x, az: prev.z, bx: cur.x, bz: cur.z, ay: prev.y, by: cur.y, half: x.halfPavedM });
      prev = cur;
    }
  }
  return list;
}

/**
 * Lowers tile terrain (tile-anchored, in place) below ramp and crossroad pavement: under
 * the pavement, across a bench beside it, then at a cut slope, as the highway grading
 * does. Ground under the highway's own pavement and verges is left alone. Returns the
 * number of vertices lowered.
 */
export function cutTerrainForInterchanges(route: WorldRoute, positions: Float32Array, anchor: Readonly<{ x: number; y: number; z: number }>, interval: readonly [number, number], plans: readonly InterchangePlan[] = interchangePlans(route)): number {
  const [start, end] = interval;
  const near = plans.filter(p => p.toM >= start - 1500 && p.fromM <= end + 1500);
  if (!near.length) return 0;
  const segments = footprints(route, near);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const reach = INTERCHANGE_BENCH_M + 40;
  for (const s of segments) { minX = Math.min(minX, s.ax, s.bx); maxX = Math.max(maxX, s.ax, s.bx); minZ = Math.min(minZ, s.az, s.bz); maxZ = Math.max(maxZ, s.az, s.bz); }
  let lowered = 0;
  const middle = (start + end) / 2, radius = (end - start) / 2 + 400;
  for (let v = 0; v < positions.length; v += 3) {
    const px = positions[v]! + anchor.x, pz = positions[v + 2]! + anchor.z, py = positions[v + 1]! + anchor.y;
    if (px < minX - reach || px > maxX + reach || pz < minZ - reach || pz > maxZ + reach) continue;
    let cap = Infinity;
    for (const s of segments) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / l2));
      const dist = Math.hypot(px - (s.ax + dx * t), pz - (s.az + dz * t)) - s.half;
      if (dist > reach) continue;
      const y = s.ay + (s.by - s.ay) * t - CLEARANCE_BELOW_PAVEMENT_M + Math.max(0, dist - INTERCHANGE_BENCH_M) * CUT_SLOPE;
      cap = Math.min(cap, y);
    }
    if (py <= cap) continue;
    // The highway's own pavement, verges and skirt toes are graded by corridor-grading.ts.
    const projection = route.project(px, pz, middle, radius), c = crossSection(projection.sample.width);
    const left = route.hasOppositeCarriageway(projection.chainage) ? oppositeAt(route, projection.chainage, projection.sample.width).vergeOuterM : c.vergeLeftM;
    if (projection.lateral > left - .3 && projection.lateral < c.vergeRightM + .3) continue;
    positions[v + 1] = cap - anchor.y;
    lowered++;
  }
  return lowered;
}

/**
 * Chainage spans where a carriageway's own outside earthwork skirt and guardrail give way
 * to a ramp, for corridor-grading.ts: side 1 is the route's right (the 'with' carriageway),
 * side 0 the left, where the mirrored other carriageway's outside edge is. The ramp's own
 * skirts, the terrain cut and the crossroad fills take their place.
 */
export function rampOpenings(route: WorldRoute, plans: readonly InterchangePlan[] = interchangePlans(route)): Array<{ side: 0 | 1; fromM: number; toM: number }> {
  return plans.flatMap(p => p.ramps.map(r => ({ side: (r.spec.carriageway === 'with' ? 1 : 0) as 0 | 1, fromM: r.fromM - 6, toM: r.toM + 6 })));
}
/** rampOpenings as a lookup. */
export function rampOpeningAt(route: WorldRoute, plans: readonly InterchangePlan[] = interchangePlans(route)): ((chainage: number, side: 0 | 1) => boolean) | undefined {
  const spans = rampOpenings(route, plans);
  if (!spans.length) return undefined;
  return (chainage, side) => spans.some(s => s.side === side && chainage >= s.fromM && chainage <= s.toM);
}
