/**
 * Highway 1 past the race finish at Banff: the stage's package ends there, the road does not. It
 * goes on east towards Canmore for another few hundred metres, drawn with the machinery of the mapped roads
 * (road-links.ts): one road link for each direction, on the highway's own cross-section, and a
 * concrete barrier between them. Nobody races here; the finish slows the car down before it ends.
 * Line: © OpenStreetMap contributors, ODbL 1.0 (ways 48288987, 583770678 and 583770677).
 */
import { BARRIER_HEIGHT_M, BARRIER_WIDTH_M } from './corridor-grading';
import { frameAt, type InterchangePaint, type MeshBuilder, type Vec } from './interchanges';
import { highwaySide, type GroupPlan, type LinkPlan, type LinkRow } from './road-links';
import { crossSection, INSIDE_SHOULDER_M, MEDIAN_VERGE_M, oppositeCarriageway, OUTSIDE_SHOULDER_M } from './carriageway';
import { ROAD_SURFACE_RISE_M } from './road-surface';
import type { WorldRoute } from './route';

export const ROAD_BEYOND_ROUTE_ID = 'hwy1-golden-banff-dev-v1';
/** Eastbound carriageway from where the drawn road has come back to it, and its height over the first point. */
const LINE: ReadonlyArray<readonly [number, number, number]> = [
  [51.209065, -115.532257, 0], [51.209022, -115.531839, 0], [51.208971, -115.531489, 0], [51.208906, -115.531084, 0], [51.20882, -115.530692, .4], [51.208714, -115.53032, 1],
  [51.208603, -115.529928, 1.8], [51.208486, -115.529579, 3.2], [51.208341, -115.529226, 4.8], [51.208196, -115.528873, 6.4], [51.208051, -115.52852, 7.6], [51.207888, -115.528123, 8.8],
];
export const BEYOND_IDS = ['beyond-east', 'beyond-west'] as const;
const STEP_M = 5;
const cache = new WeakMap<WorldRoute, GroupPlan | null>();

/** The two carriageways past the end of the route's own road, as mapped roads, or null. */
export function roadBeyond(route: WorldRoute): GroupPlan | null {
  let plan = cache.get(route);
  if (plan === undefined) cache.set(route, plan = route.id === ROAD_BEYOND_ROUTE_ID ? make(route) : null);
  return plan;
}

function make(route: WorldRoute): GroupPlan {
  const end = route.length, f = frameAt(route, end), c = crossSection(f.width), o = oppositeCarriageway(f.width), y0 = f.y + ROAD_SURFACE_RISE_M;
  const mapped = LINE.map(([lat, lon, h]) => { const p = route.frame.toLocal({ lat, lon, height: 0 }); return { x: p.x, z: p.z, h }; });
  // A curve carries the end of the drawn road over to the mapped line.
  const to = mapped[0]!, next = mapped[1]!, l = Math.hypot(to.x - f.x, to.z - f.z), d = Math.hypot(next.x - to.x, next.z - to.z), path: Array<{ x: number; z: number; h: number }> = [];
  for (let k = 0; k < 30; k++) {
    const t = k / 30, a = 2 * t ** 3 - 3 * t * t + 1, b = t ** 3 - 2 * t * t + t, p = -2 * t ** 3 + 3 * t * t, q = t ** 3 - t * t;
    path.push({ x: a * f.x + b * f.tx * l + p * to.x + q * (next.x - to.x) / d * l, z: a * f.z + b * f.tz * l + p * to.z + q * (next.z - to.z) / d * l, h: 0 });
  }
  path.push(...mapped);
  const even = resample(path);
  for (let k = 0; k < 12; k++) { const was = even.map(p => ({ ...p })); for (let i = 1; i < even.length - 1; i++) for (const v of ['x', 'z', 'h'] as const) even[i]![v] = (was[i - 1]![v] + 2 * was[i]![v] + was[i + 1]![v]) / 4; }
  const at = (i: number) => { const a = even[Math.max(0, i - 1)]!, b = even[Math.min(even.length - 1, i + 1)]!, n = Math.hypot(b.x - a.x, b.z - a.z) || 1; return i === 0 ? { nx: f.nx, nz: f.nz } : { nx: (b.z - a.z) / n, nz: -(b.x - a.x) / n }; };
  /** `line`: lateral of the innermost lane's edge; offsets run outward from it. */
  const link = (id: string, side: 1 | -1, line: number, fall: number): LinkPlan => {
    const rows: LinkRow[] = even.map((p, i) => {
      const { nx, nz } = at(i);
      return { u: 0, x: p.x + nx * line, z: p.z + nz * line, nx: nx * side, nz: nz * side, y: y0 + p.h - fall * INSIDE_SHOULDER_M - .005, tilt: -fall, left: -INSIDE_SHOULDER_M, right: width + OUTSIDE_SHOULDER_M, laneLeft: 0, laneRight: width, s: end - .5, bridge: false, beside: false, hideLeft: false, hideRight: false, hideAll: false };
    });
    if (side < 0) rows.reverse();
    rows.forEach((r, i) => { r.u = i * STEP_M; });
    return { spec: { id, kind: 'road', name: 'Trans-Canada Highway', lanes: 2, oneway: true, level: 0, points: [] }, rows, grade: .04, fromM: end - .5, toM: end - .5 };
  };
  const width = c.rightEdgeM - c.leftEdgeM, fall = (highwaySide(route, end, 1).height - highwaySide(route, end, -1).height) / (o.pavedInnerM - o.pavedOuterM);
  const links = [link(BEYOND_IDS[0], 1, c.leftEdgeM, 0), link(BEYOND_IDS[1], -1, o.pavedInnerM - INSIDE_SHOULDER_M, fall)];
  return { spec: { id: 'beyond', exit: '', name: 'Trans-Canada Highway', fromM: end - 1, toM: end, edges: [], links: links.map(q => q.spec) }, links, fromM: end - 1, toM: end };
}

/** The ramps that the route's own end cuts run on to the westbound lanes past it, the outer one farther, so that none stops in the air. */
export function runOn(route: WorldRoute, plan: GroupPlan): void {
  const west = roadBeyond(route)?.links[1]?.rows; if (!west) return;
  const end = frameAt(route, route.length), cut = plan.links.flatMap(link => link.spec.kind !== 'ramp' ? [] : [link.rows[0]!, link.rows.at(-1)!].filter(r => r.s > route.length - 2).map(row => ({ link, row, lateral: (row.x - end.x) * end.nx + (row.z - end.z) * end.nz })))
    .filter(c => c.lateral < 0).sort((a, b) => b.lateral - a.lateral);
  cut.forEach(({ link, row }, k) => {
    const first = row === link.rows[0], before = first ? link.rows[1]! : link.rows.at(-2)!, l = Math.hypot(row.x - before.x, row.z - before.z) || 1, dir = { x: (row.x - before.x) / l, z: (row.z - before.z) / l };
    // The westbound rows run towards the route: count back from their end.
    const reach = MERGE_FROM_M + k * MERGE_STEP_M, to = west[Math.max(1, west.length - 1 - Math.round(reach / STEP_M))]!, wide = (row.right - row.left) / 2, middle = (row.left + row.right) / 2, turn = (row.nx * to.nx + row.nz * to.nz) > 0 ? 1 : -1;
    const o = to.right - wide - .2, goal = { x: to.x + to.nx * (o - turn * middle), z: to.z + to.nz * (o - turn * middle), y: to.y + to.tilt * o - .025 }, away = { x: to.nz, z: -to.nx }, d = Math.hypot(goal.x - row.x, goal.z - row.z), slope = (row.y - before.y) / l;
    if (away.x * dir.x + away.z * dir.z < 0) { away.x = -away.x; away.z = -away.z; }
    const point = (t: number) => { const a = 2 * t ** 3 - 3 * t * t + 1, b = t ** 3 - 2 * t * t + t, p = 1 - a, q = t ** 3 - t * t; return { x: a * row.x + b * dir.x * d + p * goal.x + q * away.x * d, z: a * row.z + b * dir.z * d + p * goal.z + q * away.z * d, y: a * row.y + b * slope * d + p * goal.y }; };
    const count = Math.max(4, Math.round(d / STEP_M)), more: LinkRow[] = [];
    for (let i = 1; i <= count; i++) {
      const t = i / count, p = point(t), g = point(Math.min(1, t + .01)), h = point(t - .01), n = Math.hypot(g.x - h.x, g.z - h.z) || 1, side = Math.sign(row.nx * dir.z - row.nz * dir.x) || 1;
      more.push({ ...row, x: p.x, y: p.y, z: p.z, nx: side * (g.z - h.z) / n, nz: -side * (g.x - h.x) / n, tilt: to.tilt * turn * t, s: route.length - .5, bridge: false, beside: false, hideLeft: false, hideRight: false, hideAll: i === count });
    }
    if (first) link.rows.unshift(...more.reverse()); else link.rows.push(...more);
    let u = link.rows[0]!.u; link.rows.forEach((r, i) => { if (i) { const p = link.rows[i - 1]!; u += Math.hypot(r.x - p.x, r.z - p.z); } else u = 0; r.u = u; });
  });
}
const MERGE_FROM_M = 110, MERGE_STEP_M = 90;

function resample(path: ReadonlyArray<{ x: number; z: number; h: number }>): Array<{ x: number; z: number; h: number }> {
  const out = [{ ...path[0]! }]; let left = STEP_M;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!, l = Math.hypot(b.x - a.x, b.z - a.z); let from = 0;
    while (l - from >= left) { from += left; const t = from / l; out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + (b.h - a.h) * t }); left = STEP_M; }
    left -= l - from;
  }
  return out;
}

/** The median barrier between the two directions. */
export function barrierBeyond(route: WorldRoute, structure: MeshBuilder): void {
  const plan = roadBeyond(route); if (!plan) return;
  const east = plan.links[0]!.rows, c = crossSection(frameAt(route, route.length).width), from = c.pavedLeftM - MEDIAN_VERGE_M - c.leftEdgeM;
  const at = (r: LinkRow, o: number, h: number): Vec => [r.x + r.nx * o, r.y + h, r.z + r.nz * o];
  for (let i = 1; i < east.length; i++) {
    const a = east[i - 1]!, b = east[i]!, corners: Vec[] = [];
    for (const h of [-.4, BARRIER_HEIGHT_M]) corners.push(at(a, from - BARRIER_WIDTH_M, h), at(b, from - BARRIER_WIDTH_M, h), at(b, from, h), at(a, from, h));
    structure.box(corners, { bottom: true });
  }
}

/** The race's finish line on the last section: two rows of white squares across both lanes and the shoulder. */
export const FINISH_LINE_M = 137365;
export function finishLine(route: WorldRoute, interval: readonly [number, number], anchor: Readonly<{ x: number; y: number; z: number }>, lift: number): InterchangePaint[] {
  if (route.id !== ROAD_BEYOND_ROUTE_ID || FINISH_LINE_M < interval[0] || FINISH_LINE_M >= interval[1]) return [];
  const out: InterchangePaint[] = [], c = crossSection(frameAt(route, FINISH_LINE_M).width), from = c.pavedLeftM + .2, count = Math.floor((c.pavedRightM - .2 - from) / SQUARE_M);
  for (let row = 0; row < 2; row++) for (let k = row; k < count; k += 2) {
    const rows = [0, 1].map(i => {
      const f = frameAt(route, FINISH_LINE_M + (row + i) * SQUARE_M), at = (d: number): Vec => [f.x + f.nx * d - anchor.x, f.y + ROAD_SURFACE_RISE_M + lift - anchor.y, f.z + f.nz * d - anchor.z];
      return { left: at(from + k * SQUARE_M), right: at(from + (k + 1) * SQUARE_M), v: i * SQUARE_M };
    });
    out.push({ colour: 'white', rows });
  }
  return out;
}
const SQUARE_M = .8;
