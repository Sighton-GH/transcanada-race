import { damageScore } from '../vehicles/limp';
import type { VehicleState } from '../vehicles/types';

/** The replay rounds damage to four decimal places. Preserve the actual wreck
 * flag at the threshold, without spending the healthy traffic recording budget. */
export function replayDestruction(vehicle: Readonly<Pick<VehicleState, 'destroyed' | 'damage'>>): { destroyed?: boolean } {
  return vehicle.destroyed || damageScore(vehicle.damage) >= .9999 ? { destroyed: vehicle.destroyed } : {};
}
