import { damageScore, overallWear, repairVehicle, restoreDamage, restoreWear, WHEEL_IDS, type VehicleState } from '../vehicles';
import { formatMoney, spend, type WalletState } from '../race/wallet';
import { PRICES, REPAIR_FULL_WORK, ROAD_PREMIUM, wearCost, wearDue } from './service-bill';

export { REPAIR_FULL_WORK } from './service-bill';
/** Price of the work the Repair key starts: crash damage, which a station puts right for free, and worn parts. */
export function repairCost(vehicle: Readonly<VehicleState>, atStation = false): number {
  return damageCost(vehicle) * (atStation ? 0 : 1) + (wearDue(vehicle) ? Math.ceil(wearCost(vehicle, !atStation)) : 0);
}
function damageCost(vehicle: Readonly<VehicleState>): number {
  const loss = damageScore(vehicle.damage);
  return loss > 0 ? Math.max(1,Math.ceil(loss * REPAIR_FULL_WORK - 1e-8)) : 0;
}
export interface RepairOutcome { ok: boolean; reason?: 'totalled' | 'undamaged' | 'funds'; free?: boolean; cost?: number; message: string; /** Paid work starts now (repairTick). */ paid: boolean }

/** Toggle paid work: crash damage first, then worn parts. Stopping beside the pumps still repairs crash damage for free. */
export function requestRepair(vehicle: VehicleState, wallet: WalletState, atStation: boolean): RepairOutcome {
  if (vehicle.destroyed) return { ok:false, paid:false, reason:'totalled', message:'Totalled. Restore a checkpoint.' };
  const damage = damageCost(vehicle), wear = wearDue(vehicle) ? wearCost(vehicle, !atStation) : 0;
  if (!damage && !wear) return { ok:false, paid:false, reason:'undamaged', message:'The car has no damage to repair, and its parts are in good shape.' };
  if (damage && atStation && repairVehicle(vehicle,true)) {
    wallet.repairs++;
    return { ok:true, paid:false, free:true, cost:0, message:`Crash damage repaired for free at the fuel stop.${wear ? ` New parts for the worn ones cost ${formatMoney(Math.ceil(wear))}: press Repair again.` : ''}` };
  }
  if (wallet.credits < 1) return { ok:false, paid:false, reason:'funds', message: damage ? 'Earn $1 to start repairs or stop at a fuel station for a free repair.' : 'Earn some money first: every kilometre pays.' };
  wallet.repairs++;
  return { ok:true, paid:true, free:false, message: damage ? 'Repairing at $120 per second. Press Repair again to stop.'
    : `Replacing worn parts for ${formatMoney(Math.ceil(wear))}${atStation ? '' : ', which is half as much again as at a fuel stop'}. Press Repair again to stop.` };
}

/** One fixed 120 Hz tick of paid work, $1 of crash repair or 1/2400 of the worn parts. No upfront charge or outstanding debt on reload. */
export function repairTick(vehicle: VehicleState, wallet: WalletState, atStation = false): string | null {
  const cost = damageCost(vehicle);
  if (vehicle.destroyed) return 'Repair stopped.';
  if (!cost) return wearTick(vehicle, wallet, atStation);
  if (!spend(wallet,1)) return 'Out of money. Repair stopped.';
  if (cost === 1) {
    restoreDamage(vehicle);
    return wearDue(vehicle) ? null : 'Repair complete.';
  }
  const d = vehicle.damage, loss = damageScore(d);
  d.loss = loss - 1 / REPAIR_FULL_WORK;
  const scale = d.loss / loss;
  for (const key of ['structure','body','powertrain','cooling','brakes','aero','suspension'] as const) d[key] *= scale;
  for (const wheel of WHEEL_IDS) d.wheels[wheel] *= scale;
  return null;
}
function wearTick(vehicle: VehicleState, wallet: WalletState, atStation: boolean): string | null {
  const worn = overallWear(vehicle), work = Math.min(worn, 1 / REPAIR_FULL_WORK);
  if (!(worn > 0)) return 'Repair stopped.';
  if (!spend(wallet, work * PRICES.wearService * (atStation ? 1 : ROAD_PREMIUM))) return 'Out of money. Repair stopped.';
  if (work < worn) { restoreWear(vehicle, work / worn); return null; }
  restoreWear(vehicle);
  return 'Repair complete.';
}
