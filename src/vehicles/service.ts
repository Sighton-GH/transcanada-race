import { getVehicleDefinition } from './definitions';
import { restoreWear } from './wear';
import type { ServiceState, SupportTruckState, VehicleEnvironment, VehicleState } from './types';

/**
 * The fictional refuelling (or charging) truck of a mobile service, as the game plan asks (docs/prompt-pack
 * 04-VEHICLE-PHYSICS, 09-UI-UX, 24 G28): the Support key calls it, it joins from behind and pulls up beside
 * the car, the two hold the same speed while the hose boom reaches over and the transfer runs, and the link
 * breaks if the car pulls away, brakes hard or the truck is held back. Game rules only, not operating
 * procedures; the numbers are gameplay tuning.
 */
export const SUPPORT_TRUCK = {
  /** It cannot go faster than this: above it the car has to slow down to be reached. */
  topSpeedMps: 31,
  /** Speed the HUD asks for while it closes in, and that the autopilot holds. */
  adviseSpeedMps: 25,
  accelerationMps2: 2.4, brakeMps2: 5,
  /** Where it joins, behind the car; farther back it is on its way, out of sight. */
  joinBehindM: 120,
  /** How fast it closes the gap beside the car, and how hard it works at it per metre. */
  closingMps: 7, closingGain: .35,
  /** Centre to centre beside the car. */
  besideM: 3.4,
  lengthM: 8.4, widthM: 2.5,
  /** Seconds for the hose arm to swing out and put its nozzle in the filler; the transfer starts when it is in. */
  boomS: 2.6,
  /** The arm reaches a filler this far ahead of or behind its own place on the truck; it folds away beyond boomReleaseM. */
  boomReachM: 3.2, boomReleaseM: 4,
  /** From this share of its travel on, the nozzle is lined up with the filler; below it the arm is clear of the car. */
  boomAlignedAt: .7,
  /** Wheels: radius, distance from the middle to each side's contact, and where the axles are ahead of the truck's centre. */
  wheelRadiusM: .51, halfTrackM: 1.03, axlesM: [2.85, -1.85, -3.05],
  /** It backs up to a car that has stopped behind it, at most this fast, once it is more than reverseFromM past it. */
  reverseMps: 2.5, reverseFromM: 1,
  /** Following distance it keeps behind another road user in its path. */
  followGapM: 8,
} as const;

/** Road room and other road users for the truck, measured from the car (route frame, positive right). */
export interface SupportTruckRoad {
  carLateralM: number;
  /** Lateral range its centre may use. */
  leftLimitM: number; rightLimitM: number;
  /** Other road users near the car: along-route gap from the car, lateral offset, speed and size. */
  others?: readonly { gapM: number; lateralM: number; speedMps: number; lengthM: number; widthM: number }[];
}

/** The reason of a service the driver ended with the Support key: it does not start again by itself. */
export const DRIVER_CANCELLED = 'Cancelled by driver';
/** The reason of a fill that ended because the driver could not pay for more. */
export const OUT_OF_MONEY = 'Out of money';
const TRUCK_ON_ROAD = ['approaching', 'connecting', 'transferring'];

/** Which side it pulls up on: the car's left when there is room, else the right. Cars have a filler on both. */
export function supportTruckSide(road: SupportTruckRoad, carWidthM: number): -1 | 1 {
  const need = carWidthM / 2 + SUPPORT_TRUCK.widthM + .4;
  const left = road.carLateralM - road.leftLimitM, right = road.rightLimitM - road.carLateralM;
  return left >= need || left >= right ? -1 : 1;
}

function truckLateralTarget(truck: Pick<SupportTruckState, 'side'>, road: SupportTruckRoad, carWidthM: number): number {
  const half = SUPPORT_TRUCK.widthM / 2, min = carWidthM / 2 + half + .3;
  let lateral = road.carLateralM + truck.side * SUPPORT_TRUCK.besideM;
  lateral = Math.min(road.rightLimitM - half, Math.max(road.leftLimitM + half, lateral));
  // Never into the car, even where the road is narrow: then it runs with a wheel on the verge.
  if (truck.side * (lateral - road.carLateralM) < min) lateral = road.carLateralM + truck.side * min;
  return lateral;
}

/**
 * Advance the truck one step from the car's service state: it joins when the mobile service is on its way,
 * closes in beside the car, matches its speed while connected and drops back and leaves when the service
 * ends. Leaves its along-route gap, speed, side and lateral offset in state.service.truck (the caller sets
 * the drawn pose). Returns the partner the service state machine checks the link against.
 */
export function stepSupportTruck(state: VehicleState, road: SupportTruckRoad, dt: number): NonNullable<VehicleEnvironment['service']> | undefined {
  const service = state.service, car = getVehicleDefinition(state.definitionId), carSpeed = state.speedMps;
  const onRoad = service.mode === 'mobile' && TRUCK_ON_ROAD.includes(service.phase);
  if (!service.truck) {
    if (!onRoad) return undefined;
    const side = supportTruckSide(road, car.widthM);
    service.truck = { gapM: -SUPPORT_TRUCK.joinBehindM, speedMps: Math.max(0, Math.min(SUPPORT_TRUCK.topSpeedMps, carSpeed)), side, lateralM: 0, x: 0, y: 0, z: 0, heading: 0, boom: 0 };
    service.truck.lateralM = truckLateralTarget(service.truck, road, car.widthM);
  }
  const truck = service.truck;
  const linked = onRoad && (service.phase === 'connecting' || service.phase === 'transferring');
  // The nozzle comes out before the truck leaves, unless the car has driven away from it.
  const reachable = Math.abs(truck.gapM) <= (truck.boom > 0 ? SUPPORT_TRUCK.boomReleaseM : SUPPORT_TRUCK.boomReachM);
  const unplugging = !onRoad && reachable && truck.boom > SUPPORT_TRUCK.boomAlignedAt / 2;
  // Beside the car while on its way or linked; otherwise it eases off and drops back out of sight.
  let want = onRoad || unplugging ? carSpeed + Math.max(-SUPPORT_TRUCK.closingMps, Math.min(SUPPORT_TRUCK.closingMps, -truck.gapM * SUPPORT_TRUCK.closingGain)) : Math.max(0, carSpeed - 8);
  const laneHalf = SUPPORT_TRUCK.widthM / 2;
  for (const other of road.others ?? []) {
    if (Math.abs(other.lateralM - truck.lateralM) > laneHalf + other.widthM / 2 + .3) continue;
    const room = other.gapM - truck.gapM - (SUPPORT_TRUCK.lengthM + other.lengthM) / 2;
    if (room < -2 || room > 80) continue;
    want = Math.min(want, Math.max(0, other.speedMps + .4 * (room - SUPPORT_TRUCK.followGapM)));
  }
  const ahead = want;
  want = Math.min(SUPPORT_TRUCK.topSpeedMps, Math.max(0, want));
  // Rolled past a car that braked to a stop or backs away: it backs up beside it, no faster than it can, unless somebody stands behind it.
  if (onRoad && carSpeed < 1 && truck.gapM > SUPPORT_TRUCK.reverseFromM && !(road.others ?? []).some(other => {
    const room = truck.gapM - other.gapM - (SUPPORT_TRUCK.lengthM + other.lengthM) / 2;
    return room > -2 && room < 2 && Math.abs(other.lateralM - truck.lateralM) <= laneHalf + other.widthM / 2 + .3;
  })) want = Math.max(-SUPPORT_TRUCK.reverseMps, Math.min(ahead, -truck.gapM * SUPPORT_TRUCK.closingGain));
  const wasAcross = truck.lateralM;
  truck.speedMps += Math.max(-SUPPORT_TRUCK.brakeMps2 * dt, Math.min(SUPPORT_TRUCK.accelerationMps2 * dt, want - truck.speedMps));
  truck.gapM += (truck.speedMps - carSpeed) * dt;
  if (onRoad && truck.gapM < -SUPPORT_TRUCK.joinBehindM) { truck.gapM = -SUPPORT_TRUCK.joinBehindM; truck.speedMps = Math.max(0, Math.min(SUPPORT_TRUCK.topSpeedMps, carSpeed)); }
  // Behind a car it has finished with, it stays in its own lane instead of copying where the car goes.
  const past = !onRoad && truck.gapM < -SUPPORT_TRUCK.lengthM, shift = 2.2 * dt;
  const lateral = past ? Math.min(road.rightLimitM - laneHalf, Math.max(road.leftLimitM + laneHalf, truck.lateralM)) : truckLateralTarget(truck, road, car.widthM);
  truck.lateralM += Math.max(-shift, Math.min(shift, lateral - truck.lateralM));
  truck.boom = Math.max(0, Math.min(1, truck.boom + (linked && reachable ? 1 : -1) * dt / SUPPORT_TRUCK.boomS));
  // It steers into a sideways move and out again, and its wheels turn with the road.
  const drift = Math.max(-.09, Math.min(.09, Math.atan2((truck.lateralM - wasAcross) / dt, Math.max(8, truck.speedMps))));
  truck.yawRad = (truck.yawRad ?? 0) + (drift - (truck.yawRad ?? 0)) * Math.min(1, dt / .35);
  truck.rolledM = ((truck.rolledM ?? 0) + truck.speedMps * dt) % (2 * Math.PI * SUPPORT_TRUCK.wheelRadiusM);
  if (!onRoad) {
    if (truck.gapM < -SUPPORT_TRUCK.joinBehindM || Math.abs(truck.gapM) > 400) delete service.truck;
    return undefined;
  }
  return {
    partnerPresent: truck.gapM > -SUPPORT_TRUCK.joinBehindM + 1, resource: service.resource,
    relativeSpeedMps: truck.speedMps - carSpeed, distanceM: Math.hypot(truck.gapM, truck.lateralM - road.carLateralM), atStation: false,
  };
}

/** True when the truck is out on the road and close enough to be drawn. */
export function supportTruckVisible(service: Readonly<ServiceState>): boolean {
  return !!service.truck && !service.truck.outsideRoute && service.truck.gapM > -SUPPORT_TRUCK.joinBehindM + .5;
}

export function validSupportTruck(truck: unknown): truck is SupportTruckState {
  if (!truck || typeof truck !== 'object') return false;
  const t = truck as Record<string, unknown>;
  if (t.side !== -1 && t.side !== 1) return false;
  if(t.outsideRoute!==undefined&&typeof t.outsideRoute!=='boolean')return false;
  if (!['gapM', 'speedMps', 'lateralM', 'x', 'y', 'z', 'heading', 'boom'].every(key => typeof t[key] === 'number' && Number.isFinite(t[key]))) return false;
  // Written since 23 December 2026; a truck saved before that has none of them.
  const optional = (value: unknown, limit: number) => value === undefined || typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
  if (!optional(t.yawRad, 1) || !optional(t.rolledM, 100)) return false;
  if (t.wheels !== undefined && !(Array.isArray(t.wheels) && t.wheels.length === SUPPORT_TRUCK.axlesM.length * 2 && t.wheels.every(value => value !== undefined && optional(value, 1)))) return false;
  if (t.rotation !== undefined) {
    const q = t.rotation as Record<string, unknown> | null;
    if (!q || typeof q !== 'object' || !['x', 'y', 'z', 'w'].every(key => typeof q[key] === 'number' && Number.isFinite(q[key]))) return false;
    if (Math.abs(Math.hypot(q.x as number, q.y as number, q.z as number, q.w as number) - 1) > .01) return false;
  }
  return Math.abs(t.gapM as number) <= 1000 && (t.speedMps as number) >= -SUPPORT_TRUCK.reverseMps && (t.speedMps as number) <= 200 && Math.abs(t.lateralM as number) <= 200 && (t.boom as number) >= 0 && (t.boom as number) <= 1;
}

export function createServiceState(): ServiceState {
  return { phase: 'idle', mode: 'mobile', resource: 'fuel', phaseTimeS: 0,
    deliveredL: 0, deliveredKwh: 0, cooldownS: 0, reason: '' };
}
/** Seconds of refuelling that fill a hybrid's battery, however little fuel it takes. */
const HYBRID_FILL_S = 12;
/** Abstract fictional energy transfer only. These parameters are game rules, not operating procedures. */
export function requestService(state: VehicleState, mode: 'mobile' | 'stationary' = 'mobile', resource?: 'fuel' | 'electric'): boolean {
  const def = getVehicleDefinition(state.definitionId);
  const kind = resource ?? (def.propulsion === 'electric' ? 'electric' : 'fuel');
  if (state.destroyed || state.service.cooldownS > 0 || ['requested', 'approaching', 'connecting', 'transferring'].includes(state.service.phase)) return false;
  if (kind === 'electric' && def.batteryCapacityKwh <= 0 || kind === 'fuel' && def.fuelCapacityL <= 0) return false;
  // A hybrid's battery is filled along with its tank, never instead of it: a full tank is nothing to service.
  if (kind === 'fuel' && def.fuelCapacityL - state.fuelL <= 0.001 || kind === 'electric' && state.batteryKwh >= def.batteryCapacityKwh - 0.001) return false;
  // A truck still dropping back from an earlier call turns round and comes again. One that stands ahead of a stopped
  // car after a call that failed could not back up to it, so another joins from behind.
  const truck = state.service.truck && !(state.service.truck.gapM > 8 && Math.abs(state.speedMps) < 1) ? state.service.truck : undefined;
  state.service = { phase: 'requested', mode, resource: kind, phaseTimeS: 0, deliveredL: 0, deliveredKwh: 0, cooldownS: 0, reason: '', ...(truck && mode === 'mobile' ? { truck } : {}) };
  state.cruiseActive = false;
  return true;
}
export function cancelService(state: VehicleState, reason = DRIVER_CANCELLED): void {
  if (['idle', 'cancelled', 'complete'].includes(state.service.phase)) return;
  state.service.phase = 'cancelled';
  state.service.phaseTimeS = 0;
  state.service.cooldownS = 5;
  state.service.reason = reason;
}
export function stepService(state: VehicleState, environment: VehicleEnvironment, dt: number): void {
  const service = state.service;
  service.cooldownS = Math.max(0, service.cooldownS - dt);
  if (['idle', 'cancelled', 'complete'].includes(service.phase)) return;
  service.phaseTimeS += dt;
  if (state.destroyed) { cancelService(state, 'Vehicle cannot receive service'); return; }
  const partner = environment.service;
  if (service.phase === 'requested') { service.phase = 'approaching'; service.phaseTimeS = 0; }
  if (service.phase === 'approaching') {
    if (service.phaseTimeS > 90) { cancelService(state, service.mode === 'mobile' ? `The support truck could not reach you. Slow below ${Math.round(SUPPORT_TRUCK.topSpeedMps * 3.6)} km/h and call it again, or pull in at a fuel stop.` : 'Support unavailable. Pull in at a fuel stop or restore your checkpoint.'); return; }
    if (!partner?.partnerPresent) return;
    if (partner.resource !== service.resource) { cancelService(state, 'Incompatible energy service'); return; }
    if (service.mode === 'stationary' && (!partner.atStation || Math.abs(state.speedMps) > 0.5)) return;
    if (partner.distanceM > 8 || Math.abs(partner.relativeSpeedMps) > 2 || service.truck && Math.abs(service.truck.gapM) > SUPPORT_TRUCK.boomReachM) return;
    service.phase = 'connecting'; service.phaseTimeS = 0;
  }
  if (service.phase === 'connecting' || service.phase === 'transferring') {
    if (!partner?.partnerPresent || partner.resource !== service.resource || partner.distanceM > 10 || Math.abs(partner.relativeSpeedMps) > 3 || (service.mode === 'stationary' && (!partner.atStation || Math.abs(state.speedMps) > 0.5))) {
      const truck = service.mode === 'mobile' && partner?.partnerPresent;
      cancelService(state, truck && partner.relativeSpeedMps < -3 ? `The ${service.resource === 'electric' ? 'charging' : 'refuelling'} truck could not keep up. Stay under ${Math.round(SUPPORT_TRUCK.topSpeedMps * 3.6)} km/h until it is done.`
        : truck && state.speedMps < -.5 ? `You backed away from the ${service.resource === 'electric' ? 'charging' : 'refuelling'} truck. Call it again when ready.`
        : truck && partner.relativeSpeedMps > 3 ? `You slowed too sharply for the ${service.resource === 'electric' ? 'charging' : 'refuelling'} truck. Call it again when ready.`
          : service.mode === 'mobile' ? 'The support truck lost the link. Call it again when ready.' : 'Station service interrupted. Stop beside the pumps.');
      return;
    }
    // Nothing flows until the truck's nozzle is in the filler, nor while it is out again because the two drifted apart.
    const plugged = service.mode !== 'mobile' || !service.truck || service.truck.boom >= 1;
    if (service.phase === 'connecting' && service.phaseTimeS >= 2 && plugged) { service.phase = 'transferring'; service.phaseTimeS = 0; }
    if (service.phase !== 'transferring' || !plugged) return;
    const def = getVehicleDefinition(state.definitionId), payable = Math.max(0, partner.maxAmount ?? Infinity);
    if (service.resource === 'fuel') {
      const flow = dt * (service.mode === 'mobile' ? 2.4 : 3.2), amount = Math.min(def.fuelCapacityL - state.fuelL, flow, payable);
      state.fuelL += amount; service.deliveredL += amount;
      // A hybrid's small battery is filled along with its tank.
      if (def.batteryCapacityKwh > 0) state.batteryKwh = Math.min(def.batteryCapacityKwh, state.batteryKwh + def.batteryCapacityKwh * Math.max(amount / def.fuelCapacityL, dt / HYBRID_FILL_S));
      if (state.fuelL >= def.fuelCapacityL - 0.001 && state.batteryKwh >= def.batteryCapacityKwh - 0.001) finish(state);
      // The last of the money: ended here, or the idling engine would burn it and be topped up for ever.
      else if (payable < flow && state.fuelL < def.fuelCapacityL - 0.001) finish(state, OUT_OF_MONEY);
    } else {
      const flow = dt * (service.mode === 'mobile' ? 1.6 : 2.4), amount = Math.min(def.batteryCapacityKwh - state.batteryKwh, flow, payable);
      state.batteryKwh += amount; service.deliveredKwh += amount;
      if (state.batteryKwh >= def.batteryCapacityKwh - 0.001) finish(state);
      else if (payable < flow) finish(state, OUT_OF_MONEY);
    }
    if (partner.maxAmount === undefined && service.mode === 'stationary' && (service.phase as string) === 'complete') restoreWear(state);
  }
}
function finish(state: VehicleState, reason = 'Energy replenished'): void {
  state.service.phase = 'complete'; state.service.phaseTimeS = 0;
  state.service.cooldownS = 20; state.service.reason = reason;
}
