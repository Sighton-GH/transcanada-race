/** A test driver for mapped ramps and crossroads: the line it follows and how it steers. */
import { getVehicleDefinition, type VehicleInput, type VehicleState } from '../../src/vehicles';
import { OPPOSITE_CROSSFALL } from '../../src/world/corridor-grading';
import { frameAt } from '../../src/world/interchanges';
import { innerEdge, highwaySide, linkPoint, type LinkPlan, type P3 } from '../../src/world/road-links';
import type { WorldRoute } from '../../src/world/route';

export const model = getVehicleDefinition('atlas-v16');

/** Lane-centre path of a link in its direction of travel (the right-hand lane of a two-way road), with 100 m of main line on each end at the highway. */
export function linkPath(route: WorldRoute, link: LinkPlan): P3[] {
  const points: P3[] = [], { spec } = link;
  const main = (from: number, toward: number, side: 1 | -1) => Array.from({ length: 50 }, (_, i): P3 => { const s = Math.max(0, Math.min(route.length, from + toward * i * 2)), f = frameAt(route, s), e = (spec.median ? innerEdge : highwaySide)(route, s, side), lane = e.line - side * (spec.median ? -1.85 : 1.85);
    if (side > 0 || !route.hasOppositeCarriageway(s) || route.dividedShare(s) >= 1) return [f.x + f.nx * lane, e.height, f.z + f.nz * lane];
    // Where a two-way road opens into two, the other direction's lane drifts out to its own road, whose inside is the higher one.
    const d = -1.85 + (lane + 1.85) * route.dividedShare(s);
    return [f.x + f.nx * d, e.height + OPPOSITE_CROSSFALL * Math.max(0, d - e.paved), f.z + f.nz * d]; });
  const through = (side: 1 | -1, row: LinkPlan['rows'][number], taper: number, full: number) => { const t = Math.max(0, Math.min(1, (row.s - taper) / (full - taper))); return side * (-1.85 + (1.8 + 1.85) * t); };
  if (link.leaves) { const side = link.leaves.carriageway === 'with' ? 1 : -1; points.push(...main(link.leaves.taperM - side * 100, side, side)); }
  for (const row of link.rows) {
    const end = row.beside ? (link.leaves && Math.abs(row.s - link.leaves.goreM) <= Math.abs(row.s - (link.joins?.goreM ?? Infinity)) && row.u < link.rows.at(-1)!.u / 2 ? link.leaves : link.joins ?? link.leaves) : undefined;
    // On the taper the car changes lanes; past the gore it keeps to the ramp's middle.
    const o = end && (row.s - end.parallelM) * Math.sign(end.goreM - end.taperM) < 0 ? through(spec.median ? -1 : 1, row, end.taperM, end.parallelM) : spec.oneway ? (row.laneLeft + row.laneRight) / 2 : row.laneRight - 1.8;
    points.push(linkPoint(row, o));
  }
  if (link.joins) { const side = link.joins.carriageway === 'with' ? 1 : -1; points.push(...main(link.joins.taperM + side * 2, side, side)); }
  // Close enough together that the distance to the nearest point is the distance off the line.
  const fine: P3[] = [points[0]!];
  for (let i = 1; i < points.length; i++) { const a = points[i - 1]!, b = points[i]!, n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2])); for (let k = 1; k <= n; k++) fine.push([0, 1, 2].map(j => a[j]! + (b[j]! - a[j]!) * k / n) as P3); }
  return fine;
}

/** Pure pursuit along a path: the test driver only sends steering, throttle and brake. */
export function pursue(vehicle: VehicleState, path: readonly P3[], at: number, speedMps: number): VehicleInput {
  const lookahead = Math.max(8, vehicle.speedMps * .6);
  let k = at;
  while (k < path.length - 1 && Math.hypot(path[k]![0] - vehicle.position.x, path[k]![2] - vehicle.position.z) < lookahead) k++;
  const dx = path[k]![0] - vehicle.position.x, dz = path[k]![2] - vehicle.position.z;
  const right = dx * Math.cos(vehicle.heading) - dz * Math.sin(vehicle.heading);
  const curvature = 2 * right / Math.max(4, dx * dx + dz * dz);
  const steer = Math.max(-1, Math.min(1, Math.atan(model.wheelbaseM * curvature) / model.maxSteerRad));
  const fast = vehicle.speedMps > speedMps;
  return { throttle: fast ? 0 : .6, brake: vehicle.speedMps > speedMps + 2 ? .3 : 0, steer };
}

export function nearest(path: readonly P3[], x: number, z: number, from: number): number {
  let best = from, distance = Infinity;
  for (let i = Math.max(0, from - 5); i < Math.min(path.length, from + 60); i++) {
    const d = Math.hypot(path[i]![0] - x, path[i]![2] - z);
    if (d < distance) { distance = d; best = i; }
  }
  return best;
}
