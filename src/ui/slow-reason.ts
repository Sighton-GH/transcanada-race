import { getVehicleDefinition, heatLimpFactor, limpFactors, wearFactors, WHEEL_IDS, type VehicleState } from '../vehicles';
import { archLoad } from '../vehicles/crumple';
import { wheelOff } from '../vehicles/puncture';
import type { NitroDriverInput } from './nitro-gauge';

/**
 * What takes speed from the car, in words, with the way out (G06/G07/G17). The driver sees a police response, a bend and a
 * dented car at the same moment: without a reason beside the speed any of them looks like the cause. Everything here only
 * reads the rules in src/vehicles; it changes none of them.
 */
export interface SlowContext {
  /** Race money, and whether the car stands at a fuel stop, where crash damage is put right for free. */
  credits: number; atStation: boolean;
  /** Paid repair work is under way. */
  repairing: boolean;
  /** Labels of the keys, or null on a touch screen, where these are in the More menu. */
  keys: { repair: string; service: string; limiter: string } | null;
}

/** Less than this share of power or top speed lost is not worth a line: a car above about 96% durability. */
export const SLOWED_FROM = .04;

/** Share of the car's speed or power that crash damage takes, without heat, wear or flat tyres. */
export function crashLoss(vehicle: Readonly<VehicleState>): number {
  const { damage, collapse } = vehicle, limp = limpFactors(damage);
  // Torn bodywork adds drag; a crushed wing rubs on its wheel.
  const rub = collapse ? Math.max(archLoad(collapse, true), archLoad(collapse, false)) : 0;
  return Math.max(1 - limp.power, 1 - limp.topSpeed, damage.aero / 2, rub);
}

/** The state of the car that slows it, worst first, or null while it drives as it should. */
export function slowReason(vehicle: Readonly<VehicleState>, context: SlowContext): string | null {
  if (vehicle.destroyed) return null;
  const def = getVehicleDefinition(vehicle.definitionId), { keys } = context, electric = def.propulsion === 'electric';
  const repair = context.repairing ? 'REPAIRING' : context.credits < 1 && !context.atStation ? 'FREE REPAIR AT A FUEL STOP' : keys ? `PRESS ${keys.repair} TO REPAIR` : 'MORE, THEN REPAIR';
  if (electric ? vehicle.batteryKwh <= 0 : vehicle.fuelL <= 0) return `${electric ? 'BATTERY EMPTY' : 'OUT OF FUEL'} · ${keys ? `PRESS ${keys.service} FOR THE TRUCK` : 'MORE, THEN SUPPORT TRUCK'}`;
  // A crushed nose lets the coolant out, and an engine without any only creeps on.
  const coolant = vehicle.collapse?.coolant ?? 1;
  if (coolant <= 0) return `ENGINE HAS NO COOLANT · ${repair}`;
  if (WHEEL_IDS.some(id => wheelOff(vehicle, id))) return `A WHEEL IS OFF · ${repair}`;
  if (coolant < 1 && vehicle.collapse!.front > .18) return `RADIATOR LEAKS, ENGINE WILL OVERHEAT · ${repair}`;
  const flats = Object.keys(vehicle.damage.flats ?? {}).length, crash = crashLoss(vehicle), damaged = crash >= SLOWED_FROM;
  if (flats) return `SLOWED BY ${flats > 1 ? 'FLAT TYRES' : 'A FLAT TYRE'}${damaged ? ' AND DAMAGE' : ''} · ${repair}`;
  const heat = 1 - heatLimpFactor(vehicle.temperatureC), wear = 1 - wearFactors(vehicle.wear).power;
  if (damaged && crash >= Math.max(heat, wear)) return `SLOWED BY CRASH DAMAGE · ${repair}`;
  if (heat >= SLOWED_FROM && heat >= wear) return 'SLOWED BY ENGINE HEAT · STOP OR EASE OFF TO COOL IT';
  // Worn parts are never free.
  if (wear >= SLOWED_FROM) return `SLOWED BY A WORN ENGINE · ${context.repairing || context.credits >= 1 ? repair : 'EARN MONEY FOR NEW PARTS'}`;
  // A hybrid whose battery is flat has its engine alone.
  if (def.propulsion === 'hybrid' && vehicle.batteryKwh <= 0) return 'HYBRID BATTERY EMPTY · EASE OFF TO CHARGE IT';
  return null;
}

/** What holds the car back at this moment although the gas is down, or null. */
export function heldBack(vehicle: Readonly<VehicleState>, driver: NitroDriverInput, context: Pick<SlowContext, 'keys'>): string | null {
  if (vehicle.destroyed || !driver.throttleHeld && !driver.cornerAssist) return null;
  if (vehicle.limiterEnabled && vehicle.speedMps >= vehicle.limiterTargetMps - 1) return `HELD BY YOUR SPEED LIMIT · ${context.keys ? `PRESS ${context.keys.limiter} TO END IT` : 'MORE, THEN LIMITER'}`;
  if (driver.cornerAssist) return 'CORNER ASSIST · SLOWING FOR THE BEND';
  return null;
}
