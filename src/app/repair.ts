import { damageScore, repairVehicle, restoreCondition, WHEEL_IDS, type VehicleState } from '../vehicles';
import { spend, type WalletState } from '../race/wallet';

export const REPAIR_FULL_WORK = 2400;
export function repairCost(vehicle: Readonly<VehicleState>): number {
  const loss = damageScore(vehicle.damage);
  return loss > 0 ? Math.max(1,Math.ceil(loss * REPAIR_FULL_WORK - 1e-8)) : 0;
}

/** Toggle paid work. Stopping beside the pumps still gives a free complete repair. */
export function requestRepair(vehicle: VehicleState, wallet: WalletState, atStation: boolean) {
  if (vehicle.destroyed) return { ok:false, reason:'totalled', message:'Totalled. Restore a checkpoint.' };
  if (!repairCost(vehicle)) return { ok:false, reason:'undamaged', message:'The car has no damage to repair.' };
  if (atStation && repairVehicle(vehicle,true)) {
    wallet.repairs++;
    return { ok:true, free:true, cost:0, message:'Repaired for free at the fuel stop.' };
  }
  if (wallet.credits < 1) return { ok:false, reason:'funds', message:'Earn $1 to start repairs or stop at a fuel station for a free repair.' };
  wallet.repairs++;
  return { ok:true, free:false, message:'Repairing at $120 per second. Press Repair again to stop.' };
}

/** One dollar per fixed 120 Hz tick. No upfront charge or outstanding debt on reload. */
export function repairTick(vehicle: VehicleState, wallet: WalletState): string | null {
  const cost = repairCost(vehicle);
  if (vehicle.destroyed || !cost) return 'Repair stopped.';
  if (!spend(wallet,1)) return 'Out of money. Repair stopped.';
  if (cost === 1) {
    restoreCondition(vehicle);
    return 'Repair complete.';
  }
  const d = vehicle.damage, loss = damageScore(d);
  d.loss = loss - 1 / REPAIR_FULL_WORK;
  const scale = d.loss / loss;
  for (const key of ['structure','body','powertrain','cooling','brakes','aero','suspension'] as const) d[key] *= scale;
  for (const wheel of WHEEL_IDS) d.wheels[wheel] *= scale;
  return null;
}
