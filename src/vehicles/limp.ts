/**
 * Limp-on damage (G06/G07): below "totalled" (totalled.ts) damage only makes the car slower and
 * looser. Every factor has a floor, so a damaged car always still moves under its own power and
 * can still be steered and stopped. Overheating is a limp mode (reduced power), never a write-off.
 * The numbers are game calibration (modelled), chosen so a badly damaged car is clearly worse
 * but still drivable to the next fuel stop or a paid repair.
 */
import { WHEEL_IDS, type DamageState, type VehicleState, type VehicleWear } from './types';
import { wearFactors } from './wear';

/** The least share of engine power a car that is not totalled ever keeps (damage and heat together). */
export const LIMP_POWER_FLOOR = 0.3;
/** Temperature where the engine management starts cutting power, and where the cut is complete. */
export const LIMP_HEAT_START_C = 110;
export const LIMP_HEAT_FULL_C = 150;
/** Share of power kept at full heat limp (before powertrain damage). */
export const LIMP_HEAT_FLOOR = 0.45;
/** Overheating wears the powertrain, but never past this (it cannot total the car). */
export const OVERHEAT_DAMAGE_CAP = 0.5;
/** Above this temperature the HUD shows "ENGINE OVERHEATED". */
export const LIMP_MODE_WARNING_C = 125;

export interface LimpFactors {
  /** Multiplier on engine power and torque. */
  power: number;
  /** Multiplier on the speed governor envelope (top speed). */
  topSpeed: number;
  /** Multiplier on tyre grip from bent wheels and damaged tyres. */
  grip: number;
  /** Multiplier on cornering stiffness (steering response) from suspension damage. */
  cornering: number;
  /** Multiplier on how fast the steering rack follows the wheel (steering precision). */
  steerRate: number;
  /** Multiplier on brake force. */
  brakes: number;
  /** Steady steering offset in radians from uneven wheel damage (positive pulls right). */
  pullRad: number;
  /** Peak steering shimmy in radians from bent wheels and suspension (visual and felt). */
  vibrationRad: number;
}

const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
const unit = (x: number) => Number.isFinite(x) ? clamp(x, 0, 1) : 0;

/** Power share kept at a given engine temperature: 1 when cool, LIMP_HEAT_FLOOR when overheated. */
export function heatLimpFactor(temperatureC: number): number {
  if (!Number.isFinite(temperatureC)) return 1;
  const t = clamp((temperatureC - LIMP_HEAT_START_C) / (LIMP_HEAT_FULL_C - LIMP_HEAT_START_C), 0, 1);
  return 1 - (1 - LIMP_HEAT_FLOOR) * t;
}

/** Damage, heat and (where given) worn parts together. */
export function limpFactors(damage: Readonly<DamageState>, temperatureC = 35, wear?: Readonly<VehicleWear>): LimpFactors {
  const powertrain = unit(damage.powertrain), aero = unit(damage.aero), suspension = unit(damage.suspension), brakes = unit(damage.brakes);
  const frontLeft = unit(damage.wheels.frontLeft), frontRight = unit(damage.wheels.frontRight), rearLeft = unit(damage.wheels.rearLeft), rearRight = unit(damage.wheels.rearRight);
  const left = (frontLeft + rearLeft) / 2, right = (frontRight + rearRight) / 2, front = (frontLeft + frontRight) / 2;
  const wheels = (frontLeft + frontRight + rearLeft + rearRight) / 4;
  const worn = wearFactors(wear);
  return {
    power: Math.max(LIMP_POWER_FLOOR, (1 - 0.65 * powertrain) * heatLimpFactor(temperatureC) * worn.power),
    topSpeed: Math.max(0.6, (1 - 0.3 * powertrain - 0.1 * aero) * worn.topSpeed),
    grip: Math.max(0.6, 1 - 0.4 * wheels),
    cornering: Math.max(0.5, (1 - 0.5 * suspension) * worn.cornering),
    steerRate: Math.max(0.6, (1 - 0.25 * suspension - 0.15 * front) * worn.steerRate),
    brakes: Math.max(0.45, (1 - 0.55 * brakes) * worn.brakes),
    // A dragging wheel pulls the car towards its side.
    pullRad: clamp(0.03 * (right - left) + 0.008 * (frontRight - frontLeft), -0.04, 0.04),
    vibrationRad: 0.006 * Math.min(1, wheels * 1.5 + suspension * 0.5) + worn.vibrationRad,
  };
}

/** True while engine heat is cutting power, for the HUD's "ENGINE OVERHEATED" warning. */
export function inHeatLimp(state: Readonly<Pick<VehicleState, 'temperatureC' | 'destroyed'>>): boolean {
  return !state.destroyed && state.temperatureC >= LIMP_MODE_WARNING_C;
}

/** One number for "how damaged" (0 = like new, 1 = as bad as limp-on gets), for the HUD and repair price. */
export function damageScore(damage: Readonly<DamageState>): number {
  if (damage.loss !== undefined) return unit(damage.loss);
  const wheels = WHEEL_IDS.reduce((sum, id) => sum + unit(damage.wheels[id]), 0) / 4;
  return unit(0.3 * unit(damage.structure) + 0.2 * unit(damage.powertrain) + 0.1 * unit(damage.body) + 0.1 * unit(damage.cooling)
    + 0.08 * unit(damage.suspension) + 0.07 * unit(damage.brakes) + 0.05 * unit(damage.aero) + 0.1 * wheels);
}
