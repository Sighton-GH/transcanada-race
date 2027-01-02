import { getVehicleDefinition, type VehicleState } from '../vehicles';
import { redlineTorqueFactor } from '../vehicles/powertrain';

/** What the driver is doing with the nitro and throttle keys, and what the tyres report. */
export interface NitroDriverInput {
  /** The nitro key (Shift by default) or gamepad button is held. */
  held?: boolean;
  /** The accelerate key or trigger is held. */
  throttleHeld?: boolean;
  /** The brake is applied (nitro needs the brake fully released). */
  brakeHeld?: boolean;
  /** The corner assist is easing off or braking for the road ahead. */
  cornerAssist?: boolean;
  /** Reverse is selected. */
  reverse?: boolean;
  /** Smoothed: the tyres, not the powertrain, are limiting drive. */
  gripLimited?: boolean;
  /** Label of the accelerate key, for the "press W" hint. */
  throttleKey?: string;
}
export type NitroGaugeState = 'active' | 'grip' | 'cooldown' | 'low' | 'hot' | 'blocked' | 'ready';
export interface NitroGauge { state: NitroGaugeState; label: string; }

/**
 * The labels are the state alone, without the "NITRO · " prefix, where the prefix would not fit a
 * phone's gauge cell: the strip is the nitro gauge, so its own name carries the subject. Measured at
 * 69-80 px cells and up to 140% text; BOOST, GRIP LIMIT, CORNER, LIMITER and REV LIMIT all fit whole.
 */
/** Mirrors the nitro conditions in stepVehicle (no boost at or above 135 °C). */
const NITRO_MAX_TEMPERATURE_C = 135;
const RESTART_RESERVE = 10;

/**
 * HUD nitro gauge state. Nitro is a deliberately fictional extra power source: it adds
 * power and torque, never grip. When the player holds the nitro key and nothing happens,
 * the label says why (no throttle, brake on, reserve, heat, limiter, reverse, the rev limit, or the tyres are the limit).
 */
export function nitroGauge(vehicle: VehicleState, driver: NitroDriverInput = {}): NitroGauge {
  if (vehicle.nitroActive) {
    return driver.gripLimited ? { state: 'grip', label: 'GRIP LIMIT' } : { state: 'active', label: 'BOOST' };
  }
  if (vehicle.nitroCooldownS > 0) return { state: 'cooldown', label: `NITRO · ${Math.ceil(vehicle.nitroCooldownS)} S` };
  if (vehicle.nitro < RESTART_RESERVE) return { state: 'low', label: 'NITRO · LOW' };
  if (!driver.held) return { state: 'ready', label: 'NITRO' };
  if (vehicle.destroyed) return { state: 'blocked', label: 'NITRO · OFF' };
  if (vehicle.temperatureC >= NITRO_MAX_TEMPERATURE_C) return { state: 'hot', label: 'NITRO · HOT' };
  if (driver.reverse) return { state: 'blocked', label: 'NITRO · IN R' };
  if (driver.brakeHeld) return { state: 'blocked', label: 'NITRO · BRAKE' };
  if (!driver.throttleHeld) return { state: 'blocked', label: `NITRO · + ${driver.throttleKey || 'W'}` };
  if (driver.cornerAssist) return { state: 'blocked', label: 'CORNER' };
  if (vehicle.limiterEnabled && vehicle.speedMps >= vehicle.limiterTargetMps - 0.5) return { state: 'blocked', label: 'LIMITER' };
  if (redlineTorqueFactor(getVehicleDefinition(vehicle.definitionId), vehicle.engineRpm) <= 0) return { state: 'blocked', label: 'REV LIMIT' };
  return { state: 'ready', label: 'NITRO' };
}
