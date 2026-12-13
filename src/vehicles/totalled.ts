/**
 * The one definition of a "totalled" car (G06/G07). A totalled car can no longer move under its
 * own power, and it is the only damage outcome that resets the player to the last checkpoint.
 * Everything short of it is limp-on damage (see limp.ts): the car keeps driving, slower and
 * looser, and can be repaired for money anywhere or for free at a fuel stop.
 *
 * A car is totalled when either:
 *  1. a single crash is violent enough to wreck it outright: a chassis velocity change of at
 *     least TOTALLING_DELTA_V_MPS (32 m/s, 115.2 km/h) in one impact, or a roll-over that starts
 *     at TOTALLING_ROLLOVER_SPEED_MPS (30 m/s, 108 km/h) or more; or
 *  2. damage has built up until both the structure and the powertrain are at 100 %.
 * Overheating, flat tyres, broken suspension or a damaged body never total the car on their own.
 * The thresholds are game rules (modelled), not engineering crash data.
 */
import type { DamageState, VehicleState } from './types';

/** Chassis velocity change in one impact that wrecks the car outright (115.2 km/h). */
export const TOTALLING_DELTA_V_MPS = 32;
/** Speed at the moment the car went over that makes a roll-over a write-off (108 km/h). */
export const TOTALLING_ROLLOVER_SPEED_MPS = 30;
/** Accumulated structure and powertrain damage that together leave the car unable to move. */
export const TOTALLING_ACCUMULATED = 1;

export type TotalledCause = 'violent-crash' | 'high-speed-rollover' | 'accumulated-damage';

export interface CrashSeverityEvent {
  deltaVMps: number;
  rollOver?: boolean;
  /** Speed when the roll-over began; a slow tip onto the roof is not a write-off. */
  rollOverSpeedMps?: number;
}

/** Why one crash on its own wrecks the car, or null when the car can still limp on. */
export function crashTotalsCar(event: CrashSeverityEvent): TotalledCause | null {
  if (Number.isFinite(event.deltaVMps) && event.deltaVMps >= TOTALLING_DELTA_V_MPS) return 'violent-crash';
  if (event.rollOver && Number.isFinite(event.rollOverSpeedMps) && (event.rollOverSpeedMps ?? 0) >= TOTALLING_ROLLOVER_SPEED_MPS) return 'high-speed-rollover';
  return null;
}

/** Accumulated damage that leaves the car unable to move: structure and powertrain both at 100 %. */
export function damageTotalsCar(damage: Readonly<DamageState>): boolean {
  return damage.structure >= TOTALLING_ACCUMULATED && damage.powertrain >= TOTALLING_ACCUMULATED;
}

/**
 * Marks the car totalled when this crash, or the damage it has now, qualifies. Never un-totals a
 * car: only a checkpoint restore brings it back. Returns the cause when it became totalled now.
 * `VehicleState.destroyed` is the saved flag for "totalled" (the name predates this rule).
 */
export function updateTotalled(state: VehicleState, event?: CrashSeverityEvent): TotalledCause | null {
  if (state.destroyed) return null;
  const cause = (event ? crashTotalsCar(event) : null) ?? (damageTotalsCar(state.damage) ? 'accumulated-damage' : null);
  if (!cause) return null;
  state.destroyed = true;
  state.nitroActive = false; state.cruiseActive = false; state.cruiseIntegral = 0;
  return cause;
}

export function isTotalled(state: Readonly<Pick<VehicleState, 'destroyed'>>): boolean {
  return state.destroyed;
}
