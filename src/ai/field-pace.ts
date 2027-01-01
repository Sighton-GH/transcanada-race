/**
 * Which cars line up against the player (D39, 06-RACER-AI). The fifteen rivals are drawn from the
 * roster nearest the player's own car in expected stage pace, so the car chosen in the garage sets
 * the difficulty of the race instead of its result: a slow car races slow cars, and an electric car
 * races cars that stop as often as it does.
 *
 * Pace here is an engineering estimate of the average speed a car can hold over the stage, from what
 * the simulation itself charges it for: the drag and rolling work at a nominal race speed, the fuel
 * or charge that work costs, the range that gives between stops, and the time each stop takes out of
 * the average. It is not a measurement of any real car.
 */
import { VEHICLES, getVehicleDefinition, type VehicleDefinition } from '../vehicles';

/** Nominal race speed the index is worked out at (m/s), and the stage it is measured over. */
const RACE_SPEED_MPS = 70, STAGE_M = 943_930;
/** Seconds a stop takes out of the average beyond the transfer itself: slowing down, standing still and getting going again. */
const STOP_OVERHEAD_S = 60;
/** Tank-to-wheel share of petrol, drivetrain share of a battery, and the share of a car's range a racer uses before stopping. */
const ENGINE_SHARE = .32, DRIVE_SHARE = .9, USABLE_RANGE = .75;
const PETROL_MJ_PER_L = 34.2, MJ_PER_KWH = 3.6;
const AIR_DENSITY = 1.2, ROLLING_COEFFICIENT = .012, GRAVITY = 9.81;

type PaceFields = Pick<VehicleDefinition, 'massKg' | 'dragAreaM2' | 'fuelCapacityL' | 'batteryCapacityKwh' | 'stockTopSpeedMps'> & Partial<Pick<VehicleDefinition, 'downforceAreaM2'>>;

/** Kilometres the car covers between stops, at the nominal race speed. */
export function stageRangeKm(def: PaceFields): number {
  const speed = Math.min(RACE_SPEED_MPS, Math.max(1, def.stockTopSpeedMps));
  const forceN = .5 * AIR_DENSITY * (def.dragAreaM2 + (def.downforceAreaM2 ?? 0) * .1) * speed * speed + ROLLING_COEFFICIENT * def.massKg * GRAVITY;
  const tractionMjPerKm = forceN * 1000 / 1e6 / DRIVE_SHARE;
  const storedMj = def.fuelCapacityL * PETROL_MJ_PER_L * ENGINE_SHARE + def.batteryCapacityKwh * MJ_PER_KWH * DRIVE_SHARE;
  return tractionMjPerKm > 0 && storedMj > 0 ? storedMj / tractionMjPerKm : 0;
}

/** Average speed (m/s) the car can hold over the stage, stops included. */
export function racePaceMps(def: PaceFields): number {
  const speed = Math.min(RACE_SPEED_MPS, Math.max(1, def.stockTopSpeedMps));
  const rangeKm = stageRangeKm(def) * USABLE_RANGE;
  if (!(rangeKm > 0)) return speed;
  const stops = Math.max(0, Math.ceil(STAGE_M / 1000 / rangeKm) - 1);
  return STAGE_M / (STAGE_M / speed + stops * STOP_OVERHEAD_S);
}

/** Every roster car, quickest first by that estimate. */
export function fieldPaceOrder(ids: readonly string[] = VEHICLES.map(car => car.id)): string[] {
  return [...ids].sort((a, b) => racePaceMps(getVehicleDefinition(b)) - racePaceMps(getVehicleDefinition(a)) || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Cars for a field of `count` rivals around `carId`: the `window` cars nearest it in pace, taken in
 * pace order and repeated to fill the field. The player's own car is always one of them, so the
 * field is never made of cars the chosen one cannot race with.
 */
export function fieldVehicleIds(carId: string, count = 15, window = 5, ids: readonly string[] = VEHICLES.map(car => car.id)): string[] {
  const order = fieldPaceOrder(ids);
  if (!order.includes(carId)) throw new Error(`Unknown vehicle ${carId}`);
  const at = order.indexOf(carId), span = Math.max(1, Math.min(window, order.length));
  // Centre the window on the player's car, then slide it back inside the roster at either end.
  let from = Math.round(at - (span - 1) / 2);
  from = Math.max(0, Math.min(order.length - span, from));
  const near = order.slice(from, from + span);
  return Array.from({ length: Math.max(0, count) }, (_, index) => near[index % near.length]!);
}
