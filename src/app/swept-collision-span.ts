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
type Body = { state: Readonly<VehicleState>; projection: RouteProjection };
/**
 * The same for a car other than the player's. One that comes up from behind needs the road as far as the player could stop, not
 * its own whole stopping distance beyond that: it slows down behind the player. Without this a fast police car lost its body, and
 * went out of sight in plain view, whenever the road a few hundred metres in front of the player was still loading.
 */
export function bodyCollisionSpan(route: WorldRoute, body: Body, player: Body, grip: number, reactionSeconds: number): NationalOccupiedSpan {
  const span = stoppingCollisionSpan(route, body.state, body.projection, grip, reactionSeconds);
  if (body === player || body.state === player.state || body.projection.chainage >= player.projection.chainage) return span;
  const own = stoppingCollisionSpan(route, player.state, player.projection, grip, reactionSeconds);
  return { startChainage: span.startChainage, endChainage: Math.min(span.endChainage, Math.max(own.endChainage, sweptCollisionSpan(route, body.state, body.projection).endChainage)) };
}

// The Hope preview has ~2.2 km tiles. A stable neighbourhood prevents braking
// before a corner from repeatedly evicting and fetching the approaching tile.
// Keep every actual actor and stopping-distance requirement, even outside it.
export function hopePreviewPrefetch(route: WorldRoute, demand: NationalDemand): NationalDemand {
  const nearby = { startChainage: Math.max(0, demand.chainage - 400),
    endChainage: Math.min(route.length, demand.chainage + 400) };
  return { ...demand, actorSpans: [...(demand.actorSpans ?? []), nearby] };
}

/** The view ahead is asked for in steps of about one tile, so that it can be shortened by whole tiles. */
export const VIEW_STEP_M = 2200;
/**
 * The road that is drawn ahead: everything up to the render distance, loaded while the car drives and long before
 * it gets there. It only ever adds to `demand`, which is what the drive needs, and gives way to it: where the whole
 * view does not fit in memory it is shortened by one tile at a time.
 */
export function viewPrefetch(route: WorldRoute, demand: NationalDemand, viewM: number, fits: (request: NationalDemand) => boolean, direction: 1|-1 = 1): NationalDemand {
  for (let ahead = viewM; ahead > 0; ahead -= VIEW_STEP_M) {
    const seen = direction === 1 ? { startChainage: demand.chainage, endChainage: Math.min(route.length, demand.chainage + ahead) }
      : { startChainage: Math.max(0,demand.chainage-ahead), endChainage: demand.chainage };
    const wider = { ...demand, actorSpans: [...(demand.actorSpans ?? []), seen] };
    if (fits(wider)) return wider;
  }
  return demand;
}

/** The whole stopping interval of every body, the player's (first) with its lookahead. */
export function fullDriveCoverage(route: WorldRoute, bodies: readonly {state:Readonly<VehicleState>; projection:RouteProjection}[], grip: number, latency: number): NationalDemand & {actorSpans:NationalOccupiedSpan[]} {
  const player=bodies[0]!;
  return {...streamingDemand(player.state,player.projection,grip,latency),
    actorSpans:bodies.map(body=>bodyCollisionSpan(route,body,player,grip,1+latency))};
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
  const full=fullDriveCoverage(route,bodies,grip,latency);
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

/**
 * The body that gives up its road first when the player's and everyone's road together do not fit: the one farthest
 * along the route from the player (first). A car close enough to be demoted in plain view (HANDOFF_NEAR_M, with a
 * margin so that it cannot come that close within one tick) or not standing on its wheels is never released.
 */
function farthestReleasable<T extends {state:Readonly<VehicleState>; projection:RouteProjection}>(bodies: readonly T[]): T|null {
  const player=bodies[0]!;
  let far:T|null=null,at=0;
  for(const body of bodies.slice(1)){
    const position=body.state.position,near=player.state.position;
    if(Math.hypot(position.x-near.x,position.z-near.z)<=HANDOFF_NEAR_M+50)continue;
    if(Math.abs(body.state.verticalSpeedMps??0)>=.5||!Object.values(body.state.wheels).every(wheel=>wheel.grounded))continue;
    const distance=Math.abs(body.projection.chainage-player.projection.chainage);
    if(distance>=at){at=distance;far=body;}
  }
  return far;
}

/**
 * The bodies that keep their road, player first. `pin` holds the road under the given bodies and says whether the
 * player has any (null when not); `fits` whether that road and everything they may reach fits in memory. Bodies are
 * released one at a time, farthest first, until it does. When even the near ones do not fit, driveCoverage shortens
 * the lookahead: a drive is never ended because cars are spread out along the road.
 */
export function keepFittingBodies<T extends {state:Readonly<VehicleState>; projection:RouteProjection}>(all: readonly T[], pin: (bodies: readonly T[])=>boolean, fits: (bodies: readonly T[])=>boolean): readonly T[]|null {
  for(let bodies=all;;){
    if(!pin(bodies))return null;
    const far=bodies.length<2||fits(bodies)?null:farthestReleasable(bodies);
    if(!far)return bodies;
    bodies=bodies.filter(body=>body!==far);
  }
}

/** Within this distance of the player a body is never demoted (TransCanadaGame.handoffBodies). */
export const HANDOFF_NEAR_M = 250;
/**
 * Farther than this along the route from the player, a body no longer holds installed collision.
 * Two Hope tiles are about 4.4 km; this keeps the field near the player physical while a car
 * left kilometres behind (a slow civilian, a stopped rival) lets its old tile retire.
 */
export const HANDOFF_KEEP_M = 1500;

/**
 * Whether a body other than the player keeps physical collision coverage this tick, and so pins
 * the tiles under it: always within HANDOFF_NEAR_M of the player; otherwise while its one-second
 * stopping span lies on installed collision and it is within HANDOFF_KEEP_M of the player along
 * the route. Before this, a body far behind stayed physical because its tile was installed and
 * the tile stayed installed because the body pinned it, so a third tile had to install at the
 * next seam. A body left out is demoted at the next tick after its tile retires
 * (PhysicalAgentContext.hasPromotionCoverage), never while collision is still under it.
 */
export function keepsHandoffCoverage(
  player: {state:Readonly<VehicleState>; projection:RouteProjection},
  body: {state:Readonly<VehicleState>; projection:RouteProjection},
  stopInstalled: () => boolean,
): boolean {
  if (Math.hypot(body.state.position.x-player.state.position.x, body.state.position.z-player.state.position.z) <= HANDOFF_NEAR_M) return true;
  return Math.abs(body.projection.chainage-player.projection.chainage) <= HANDOFF_KEEP_M && stopInstalled();
}

/**
 * Limits the optional prefetch to what the player can reach. The player and every body within
 * HANDOFF_NEAR_M keep their full prefetch spans. A farther body keeps its prefetch span only
 * while that span already lies on installed collision; otherwise it keeps just its one-second
 * stopping span, which is installed (a far body is only physical while it is), so the request
 * still holds the whole safety window. Such a body is demoted at the edge of the installed road
 * instead of pulling in another tile: a rival racing far ahead at twice the limit has a stopping
 * span over a kilometre long and, before this, could make a third tile install while the field
 * behind still occupied the two old ones. `bodies` and `demand.actorSpans` share one order.
 */
export function limitPrefetchToPlayer(
  route: WorldRoute,
  demand: NationalDemand,
  bodies: readonly {state:Readonly<VehicleState>; projection:RouteProjection}[],
  grip: number,
  installed: (span:NationalOccupiedSpan)=>boolean,
): NationalDemand {
  const spans=demand.actorSpans;
  if(!spans||spans.length!==bodies.length)return demand;
  const player=bodies[0]!.state;
  return {...demand,actorSpans:spans.map((span,i)=>{
    if(i===0)return span;
    const {state,projection}=bodies[i]!;
    if(Math.hypot(state.position.x-player.position.x,state.position.z-player.position.z)<=HANDOFF_NEAR_M||installed(span))return span;
    return bodyCollisionSpan(route,{state,projection},bodies[0]!,grip,1);
  })};
}
