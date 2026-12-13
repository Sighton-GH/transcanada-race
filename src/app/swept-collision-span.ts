import { ROADSIDE_M } from '../world/carriageway';
import { getVehicleDefinition, VEHICLE_FIXED_DT } from '../vehicles';
import type { VehicleState } from '../vehicles';
import type { NationalDemand, NationalOccupiedSpan } from '../world/national-streaming';
import type { RouteProjection, WorldRoute } from '../world/route';

// Cover either travel direction, including lateral/vertical speed in the body's local axes.
// The full length/width diagonal leaves room for the wheel reach and motion during a tick.
export function sweptCollisionSpan(route: WorldRoute, vehicle: Readonly<VehicleState>, projection: RouteProjection): NationalOccupiedSpan {
  const def = getVehicleDefinition(vehicle.definitionId);
  const horizontalBound = Math.hypot(vehicle.speedMps, vehicle.lateralSpeedMps, vehicle.verticalSpeedMps ?? 0);
  const extent = Math.hypot(def.lengthM, def.widthM) + 2 + horizontalBound * VEHICLE_FIXED_DT;
  return { startChainage: Math.max(0, projection.chainage - extent), endChainage: Math.min(route.length, projection.chainage + extent) };
}

export function streamingDemand(vehicle: Readonly<VehicleState>, projection: RouteProjection, grip: number, latencySeconds: number): NationalDemand {
  const heading = vehicle.heading - projection.sample.heading;
  const along = vehicle.speedMps * Math.cos(heading) - vehicle.lateralSpeedMps * Math.sin(heading);
  return { chainage: projection.chainage, velocityMps: along, latencySeconds,
    brakingDecelerationMps2: Math.max(.25, 2 * grip * (projection.distance > projection.sample.width/2 + ROADSIDE_M ? .58 : 1) * (1 - vehicle.damage.brakes)) };
}

export function stoppingCollisionSpan(route: WorldRoute, vehicle: Readonly<VehicleState>, projection: RouteProjection, grip: number, reactionSeconds: number): NationalOccupiedSpan {
  const footprint = sweptCollisionSpan(route, vehicle, projection);
  const { velocityMps, brakingDecelerationMps2 } = streamingDemand(vehicle, projection, grip, reactionSeconds);
  const speed = Math.abs(velocityMps);
  const deceleration = Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length < 2 ? .25 : brakingDecelerationMps2;
  const distance = speed * reactionSeconds + speed ** 2 / (2 * deceleration);
  return { startChainage: Math.max(0, footprint.startChainage - (velocityMps < 0 ? distance : 0)),
    endChainage: Math.min(route.length, footprint.endChainage + (velocityMps > 0 ? distance : 0)) };
}

// The Hope preview has ~2.2 km tiles. A stable neighbourhood prevents braking
// before a corner from repeatedly evicting and fetching the approaching tile.
// Keep every actual actor and stopping-distance requirement, even outside it.
export function hopePreviewPrefetch(route: WorldRoute, demand: NationalDemand): NationalDemand {
  const nearby = { startChainage: Math.max(0, demand.chainage - 400),
    endChainage: Math.min(route.length, demand.chainage + 400) };
  return { ...demand, actorSpans: [...(demand.actorSpans ?? []), nearby] };
}

/** A long airborne or damaged-brake prediction can cover tens of kilometres.
 * If that cannot be resident simultaneously, keep a moving interval around
 * every body. Recheck before every physics step, including while airborne. */
export function driveCoverage(
  route: WorldRoute,
  bodies: readonly {state:Readonly<VehicleState>; projection:RouteProjection}[],
  grip: number, latency: number,
  fits: (request:NationalDemand)=>boolean,
): NationalDemand {
  const player=bodies[0]!;
  const full={...streamingDemand(player.state,player.projection,grip,latency),
    actorSpans:bodies.map(({state,projection})=>stoppingCollisionSpan(route,state,projection,grip,1+latency))};
  if (fits(full)) return full;
  // Explicit spans replace the coordinator's additional speed-based lookahead.
  // Never shorten the actual swept footprint, even on a short final tile.
  const footprints=bodies.map(({state,projection})=>sweptCollisionSpan(route,state,projection));
  for (const seconds of [4+latency,2,1]){
    const actorSpans=footprints.map((foot,i)=>{
      const v=bodies[i]!.state, distance=seconds*Math.hypot(v.speedMps,v.lateralSpeedMps);
      const stop=full.actorSpans[i]!;
      return {startChainage:Math.max(foot.startChainage-distance,stop.startChainage),
        endChainage:Math.min(foot.endChainage+distance,stop.endChainage)};
    });
    const window={...full,velocityMps:0,actorSpans};
    if(fits(window))return window;
  }
  return {...full,velocityMps:0,actorSpans:footprints};
}
