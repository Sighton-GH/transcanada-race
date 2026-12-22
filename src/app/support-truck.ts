/**
 * Puts the mobile service's refuelling (or charging) truck on the road around the car: the road room and
 * other road users it sees, and its drawn pose from its place along the route (src/vehicles/service.ts,
 * stepSupportTruck). Fictional game rules only.
 */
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
  const leftLimitM = twoWay ? twoWayLaneCentres(s.width).centreLineM + .2 : c.leftEdgeM, rightLimitM = c.pavedRightM + .6;
  const others = obstacles.filter(o => o.id !== 'player' && o.direction > 0 && Math.abs(o.progressM - chainageM) < 200)
    .map(o => ({ gapM: o.progressM - chainageM, lateralM: o.laneOffsetM, speedMps: Math.max(0, o.speedMps), lengthM: o.lengthM, widthM: o.widthM }));
  return { carLateralM: lateralM, leftLimitM, rightLimitM, others };
}

/** Its drawn pose (route frame) from its gap along the route and lateral offset. */
export function placeSupportTruck(state: VehicleState, route: WorldRoute, chainageM: number): void {
  const truck = state.service.truck;
  if (!truck) return;
  const at = Math.max(0, Math.min(route.length, chainageM + truck.gapM)), s = route.sample(at);
  truck.x = s.x + Math.cos(s.heading) * truck.lateralM;
  truck.z = s.z - Math.sin(s.heading) * truck.lateralM;
  truck.y = s.y + ROAD_SURFACE_RISE_M;
  truck.heading = s.heading;
}

/** One step of the truck for the car: road room, kinematics and pose. Returns the service partner it offers. */
export function advanceSupportTruck(state: VehicleState, route: WorldRoute, chainageM: number, lateralM: number, obstacles: readonly RouteFollowerObstacle[], dt: number) {
  if (!state.service.truck && state.service.mode !== 'mobile') return undefined;
  const partner = stepSupportTruck(state, supportTruckRoad(route, chainageM, lateralM, obstacles), dt);
  placeSupportTruck(state, route, chainageM);
  return partner;
}

/** HUD line for the mobile service, e.g. "TRUCK · SLOW TO 110 KM/H" or "TRUCK · FUEL 64%". */
export function supportTruckHud(state: Readonly<VehicleState>, fraction: number): string | null {
  const service = state.service, truck = service.truck, kind = service.resource === 'electric' ? 'CHARGE' : 'FUEL';
  if (service.mode !== 'mobile') return null;
  if (service.phase === 'transferring') return `TRUCK · ${kind} ${Math.round(fraction * 100)}%`;
  if (service.phase === 'connecting') return 'TRUCK · HOSE CONNECTING';
  if (service.phase === 'requested' || service.phase === 'approaching') {
    if (state.speedMps > SUPPORT_TRUCK.topSpeedMps - .5) return `TRUCK · SLOW TO ${Math.round(SUPPORT_TRUCK.adviseSpeedMps * 3.6)} KM/H`;
    if (!truck || truck.gapM <= -SUPPORT_TRUCK.joinBehindM + .5) return 'TRUCK · ON ITS WAY';
    return Math.abs(truck.gapM) < 8 ? 'TRUCK · HOLD YOUR SPEED' : `TRUCK · ${Math.round(Math.abs(truck.gapM))} M ${truck.gapM < 0 ? 'BEHIND' : 'AHEAD'}`;
  }
  return null;
}
