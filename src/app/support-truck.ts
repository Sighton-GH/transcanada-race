/**
 * Puts the mobile service's refuelling (or charging) truck on the road around the car: the road room and
 * other road users it sees, and its drawn pose from its place along the route (src/vehicles/service.ts,
 * stepSupportTruck). Fictional game rules only.
 */
import { eastHasExtra } from '../world/lane-survey';
import type { RouteFollowerObstacle } from '../ai/physical-agents';
import { SUPPORT_TRUCK, stepSupportTruck, type SupportTruckRoad, type VehicleState } from '../vehicles';
import { crossSection, twoWayLaneCentres, undividedSection } from '../world/carriageway';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import type { WorldRoute } from '../world/route';

/** Room for the truck beside a car at this chainage and lateral offset, and the same-direction traffic near it. */
export function supportTruckRoad(route: WorldRoute, chainageM: number, lateralM: number, obstacles: readonly RouteFollowerObstacle[] = []): SupportTruckRoad {
  const s = route.sample(chainageM), twoWay = route.undividedAt(chainageM);
  const c = twoWay ? undividedSection(s.width) : crossSection(s.width);
  // On a two-way road it stays on its own side of the centre line: on the shoulder when the car is in the lane.
  const leftLimitM = twoWay ? twoWayLaneCentres(s.width, eastHasExtra(route, chainageM)).centreLineM + .2 : c.leftEdgeM, rightLimitM = c.pavedRightM + .6;
  const others = obstacles.filter(o => o.id !== 'player' && o.direction > 0 && Math.abs(o.progressM - chainageM) < 200)
    .map(o => ({ gapM: o.progressM - chainageM, lateralM: o.laneOffsetM, speedMps: Math.max(0, o.speedMps), lengthM: o.lengthM, widthM: o.widthM }));
  return { carLateralM: lateralM, leftLimitM, rightLimitM, others };
}

/** Height of the road or ground at a place in the route frame, near an expected height; undefined where none is loaded. */
export type GroundHeight = (x: number, z: number, expectedY: number) => number | undefined;

/** A wheel rides up or down this far on its springs before the truck itself follows. */
const WHEEL_TRAVEL_M = .12;
/** Ground further than this from what the other wheels stand on is a hole or a wall, not the road. */
const MAX_STEP_M = .25;

/**
 * Its drawn pose (route frame) from its gap along the route and lateral offset: standing on its six wheels.
 * The road under it rises, falls and leans, and far from the route frame's origin the frame's own level leans
 * from the real one, so the pose is the plane through the road's heights under the wheels. `ground` gives the
 * surface the cars drive on; without it (or past the loaded road) the route's own line and grade are used.
 */
export function placeSupportTruck(state: VehicleState, route: WorldRoute, chainageM: number, ground?: GroundHeight): void {
  const truck = state.service.truck;
  if (!truck) return;
  const { axlesM, halfTrackM } = SUPPORT_TRUCK, clamp = (m: number) => Math.max(0, Math.min(route.length, m));
  const logical=chainageM+truck.gapM;
  if(logical<0||logical>route.length)truck.outsideRoute=true;else delete truck.outsideRoute;
  const at = clamp(logical), s = route.sample(at), front = route.sample(clamp(at + axlesM[0])), rear = route.sample(clamp(at + axlesM[2]));
  // Between its own axles, so it turns through a bend instead of from one straight of the line to the next.
  const run = Math.hypot(front.x - rear.x, front.z - rear.z), along = run > .5 ? Math.atan2(front.x - rear.x, front.z - rear.z) : s.heading, grade = run > .5 ? (front.y - rear.y) / run : s.grade;
  const heading = along + (truck.yawRad ?? 0), sin = Math.sin(heading), cos = Math.cos(heading), level = 1 / Math.hypot(1, grade);
  truck.x = s.x + Math.cos(along) * truck.lateralM;
  truck.z = s.z - Math.sin(along) * truck.lateralM;
  truck.heading = heading;
  const spots = axlesM.flatMap(ahead => [-1, 1].map(side => {
    const v = ahead * level, u = side * halfTrackM, expected = s.y + ROAD_SURFACE_RISE_M + grade * v;
    const found = ground?.(truck.x + cos * u + sin * v, truck.z - sin * u + cos * v, expected);
    return { u, v, y: found ?? expected, found: found !== undefined, over: found === undefined ? 0 : found - expected };
  }));
  // A wheel over a crack in the road, or beside the edge of a bridge, stands as high over the line as the others do.
  const heights = spots.filter(spot => spot.found).map(spot => spot.over).sort((a, b) => a - b), usual = heights.length ? (heights[(heights.length - 1) >> 1]! + heights[heights.length >> 1]!) / 2 : 0;
  for (const spot of spots) if (!spot.found || Math.abs(spot.over - usual) > MAX_STEP_M) spot.y += usual - spot.over;
  // Least squares plane through the six: y = middle + across * u + ahead * v.
  const mean = (f: (spot: typeof spots[number]) => number) => spots.reduce((sum, spot) => sum + f(spot), 0) / spots.length;
  const midV = mean(p => p.v), midY = mean(p => p.y), across = mean(p => p.u * p.y) / mean(p => p.u * p.u);
  const ahead = mean(p => (p.v - midV) * (p.y - midY)) / mean(p => (p.v - midV) ** 2), middle = midY - ahead * midV;
  truck.y = middle;
  // Turned to its heading, then pitched and rolled onto that plane.
  const pitch = Math.atan(ahead), roll = Math.asin(across / Math.hypot(1, across, ahead)), upY = Math.cos(pitch) * Math.cos(roll);
  const [sh, ch] = [Math.sin(heading / 2), Math.cos(heading / 2)], [sp, cp] = [Math.sin(-pitch / 2), Math.cos(pitch / 2)], [sr, cr] = [Math.sin(roll / 2), Math.cos(roll / 2)];
  truck.rotation = { x: ch * sp * cr + sh * cp * sr, y: sh * cp * cr - ch * sp * sr, z: ch * cp * sr - sh * sp * cr, w: ch * cp * cr + sh * sp * sr };
  truck.wheels = spots.map(p => Math.max(-WHEEL_TRAVEL_M, Math.min(WHEEL_TRAVEL_M, (p.y - middle - across * p.u - ahead * p.v) * upY)));
}

/** One step of the truck for the car: road room, kinematics and pose. Returns the service partner it offers. */
export function advanceSupportTruck(state: VehicleState, route: WorldRoute, chainageM: number, lateralM: number, obstacles: readonly RouteFollowerObstacle[], dt: number, ground?: GroundHeight) {
  if (!state.service.truck && state.service.mode !== 'mobile') return undefined;
  const partner = stepSupportTruck(state, supportTruckRoad(route, chainageM, lateralM, obstacles), dt);
  placeSupportTruck(state, route, chainageM, ground);
  return partner&&state.service.truck?.outsideRoute?{...partner,partnerPresent:false}:partner;
}

/** HUD line for the mobile service, e.g. "TRUCK · SLOW TO 110 KM/H" or "TRUCK · FUEL 64%". */
export function supportTruckHud(state: Readonly<VehicleState>, fraction: number): string | null {
  const service = state.service, truck = service.truck, kind = service.resource === 'electric' ? 'CHARGE' : 'FUEL';
  if (service.mode !== 'mobile') return null;
  if (service.phase === 'transferring' && !(truck && truck.boom < 1)) return `TRUCK · ${kind} ${Math.round(fraction * 100)}%`;
  if (service.phase === 'connecting' || service.phase === 'transferring') return 'TRUCK · HOSE CONNECTING';
  if (service.phase === 'requested' || service.phase === 'approaching') {
    if (state.speedMps > SUPPORT_TRUCK.topSpeedMps - .5) return `TRUCK · SLOW TO ${Math.round(SUPPORT_TRUCK.adviseSpeedMps * 3.6)} KM/H`;
    if (!truck || truck.outsideRoute || truck.gapM <= -SUPPORT_TRUCK.joinBehindM + .5) return 'TRUCK · ON ITS WAY';
    return Math.abs(truck.gapM) < 8 ? 'TRUCK · HOLD YOUR SPEED' : `TRUCK · ${Math.round(Math.abs(truck.gapM))} M ${truck.gapM < 0 ? 'BEHIND' : 'AHEAD'}`;
  }
  return null;
}
