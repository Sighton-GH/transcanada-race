import type { DamageState, VehicleState } from './types';
import { damageScore } from './limp';

export type TotalledCause = 'violent-crash' | 'high-speed-rollover' | 'accumulated-damage';

export function damageTotalsCar(damage: Readonly<DamageState>): boolean {
  return damageScore(damage) >= 1 - Number.EPSILON;
}

/** Keep the last sliver visible until the same threshold that ends the drive. */
export function durabilityPercent(vehicle: Readonly<Pick<VehicleState,'damage'|'destroyed'>>): number {
  return vehicle.destroyed || damageTotalsCar(vehicle.damage) ? 0 : Math.max(1,Math.round(100*(1-damageScore(vehicle.damage))));
}

export function updateTotalled(state: VehicleState, event?: {deltaVMps:number;rollOver?:boolean}): TotalledCause | null {
  if (state.destroyed || !damageTotalsCar(state.damage)) return null;
  state.destroyed = true;
  state.nitroActive = false; state.cruiseActive = false; state.cruiseIntegral = 0;
  return event?.rollOver ? 'high-speed-rollover' : (event?.deltaVMps ?? 0) >= 50 ? 'violent-crash' : 'accumulated-damage';
}

export function isTotalled(state: Readonly<Pick<VehicleState, 'destroyed'>>): boolean {
  return state.destroyed;
}
