/**
 * Repairs (G07): the instant paid "magic" repair works anywhere, even while driving; stopped at a
 * fuel stop the repair is free (the station repair that existed before round 6). A totalled car
 * cannot be repaired: only the reset to the last checkpoint brings it back.
 */
import { damageScore, repairVehicle, restoreCondition, type VehicleState } from '../vehicles';
import { formatMoney, spend, type WalletState } from '../race/wallet';

/** Price of the instant repair: a call-out charge plus the work, rounded to $10 (modelled). */
export const REPAIR_CALL_OUT = 100;
export const REPAIR_FULL_WORK = 2400;
/** Below this damage score there is nothing worth repairing. */
export const REPAIR_MIN_SCORE = 0.005;

export function repairCost(vehicle: Readonly<VehicleState>): number {
  const score = damageScore(vehicle.damage);
  if (score < REPAIR_MIN_SCORE) return 0;
  return Math.round((REPAIR_CALL_OUT + REPAIR_FULL_WORK * score) / 10) * 10;
}

export type RepairOutcome =
  | { ok: true; cost: number; free: boolean; message: string }
  | { ok: false; reason: 'totalled' | 'undamaged' | 'funds'; cost: number; message: string };

/**
 * The repair key. `atStation`: the car is stopped beside a fuel stop's pumps, where the repair is
 * free. Anywhere else it costs repairCost() and is refused, changing nothing, if money is short.
 */
export function requestRepair(vehicle: VehicleState, wallet: WalletState, atStation: boolean): RepairOutcome {
  const cost = repairCost(vehicle);
  if (vehicle.destroyed) return { ok: false, reason: 'totalled', cost, message: 'The car is totalled. It goes back to the last checkpoint.' };
  if (cost === 0) return { ok: false, reason: 'undamaged', cost, message: 'The car has no damage to repair.' };
  if (atStation && repairVehicle(vehicle, true)) {
    wallet.repairs++;
    return { ok: true, cost: 0, free: true, message: 'Repaired for free at the fuel stop.' };
  }
  if (!spend(wallet, cost)) {
    return { ok: false, reason: 'funds', cost, message: `Repair costs ${formatMoney(cost)}; you have ${formatMoney(wallet.credits)}. Keep driving to earn more, or stop at a fuel stop for a free repair.` };
  }
  restoreCondition(vehicle);
  wallet.repairs++;
  return { ok: true, cost, free: false, message: `Repaired for ${formatMoney(cost)}.` };
}
