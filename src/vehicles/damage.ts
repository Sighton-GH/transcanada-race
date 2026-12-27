import { WHEEL_IDS, type DamageState, type VehicleState } from './types';
import { cancelService } from './service';
import { damageScore } from './limp';
import { restoreWear } from './wear';
import { updateTotalled, type TotalledCause } from './totalled';

export function createDamageState(): DamageState {
  return { structure: 0, body: 0, powertrain: 0, cooling: 0, brakes: 0, aero: 0,
    suspension: 0, wheels: { frontLeft: 0, frontRight: 0, rearLeft: 0, rearRight: 0 } };
}
export interface CollisionEvent {
  increment?:number;
  /** Magnitude of chassis velocity change attributable to the collision, not total travel speed. */
  deltaVMps: number;
  side: 'front' | 'rear' | 'left' | 'right' | 'bottom';
  /** Suppress duplicate callbacks from the same physical contact in the caller. */
  rollOver?: boolean;
  /** Speed when a roll-over began (totalled.ts: a faster roll consumes more durability). */
  rollOverSpeedMps?: number;
}
/**
 * Adds collision damage. Below "totalled" (totalled.ts) damage only reduces performance (limp.ts);
 * returns the totalled cause when this crash wrecked the car, otherwise null.
 */
export function applyCollision(state: VehicleState, event: CollisionEvent): TotalledCause | null {
  if (!Number.isFinite(event.deltaVMps) || event.deltaVMps < 0) throw new Error('Invalid collision delta-v');
  state.cruiseActive = false; state.cruiseIntegral = 0;
  cancelService(state, 'Service interrupted by collision');
  // Bumps below about 10 km/h of velocity change leave no structural mark.
  const severity = event.increment ?? Math.min(1, Math.max(0, event.deltaVMps - 2.8) ** 2 / 900);
  if (severity <= 0 && !event.rollOver) return null;
  const d = state.damage;
  // A single durability pool pays for each hit, including rolls that do not stop the car.
  const impact = event.increment!==undefined?event.increment*.42:Math.max(0, event.deltaVMps - 2.8) ** 2 / 2600;
  const roll = event.rollOver ? .06 + Math.min(.34, Math.max(0,event.rollOverSpeedMps ?? 0) / 150) : 0;
  d.loss = Math.min(1, damageScore(d) + impact + roll);
  const add = (key: Exclude<keyof DamageState, 'wheels' | 'loss' | 'dents' | 'loose' | 'flats'>, amount: number) => { d[key] = Math.min(1, d[key] + amount); };
  add('structure', severity * 0.85 + (event.rollOver ? 0.06 : 0));
  add('body', severity * 1.2 + (event.rollOver ? 0.15 : 0));
  add('aero', severity * 0.8);
  add('suspension', severity * (event.side === 'bottom' ? 1.3 : 0.45));
  add('powertrain', severity * (event.side === 'rear' ? 0.9 : 0.35));
  add('cooling', severity * (event.side === 'front' ? 0.95 : 0.2));
  add('brakes', severity * 0.15);
  for (const wheel of WHEEL_IDS) {
    const hit = event.side === 'bottom' || (event.side === 'front' && wheel.startsWith('front')) || (event.side === 'rear' && wheel.startsWith('rear')) || (event.side === 'left' && wheel.endsWith('Left')) || (event.side === 'right' && wheel.endsWith('Right'));
    const increase=severity*(hit?1:.12);
    if(d.flats?.[wheel]!==undefined)d.flats[wheel]=Math.min(1,d.flats[wheel]!+increase);
    else d.wheels[wheel]=Math.min(1,d.wheels[wheel]+increase);
  }
  return updateTotalled(state, event);
}
/** Free station repair of crash damage: requires an actual station and a stopped vehicle. Worn parts stay worn (wear.ts). */
export function repairVehicle(state: VehicleState, atStation: boolean): boolean {
  if (!atStation || state.destroyed || Math.abs(state.speedMps) > 0.5 || Math.abs(state.lateralSpeedMps) > 0.5) return false;
  return restoreDamage(state);
}
/**
 * Takes all crash damage off a car that is not totalled (a completed paid repair and the station
 * repair both end here). A totalled car is only recovered by restoring a checkpoint.
 */
export function restoreDamage(state: VehicleState): boolean {
  if (state.destroyed) return false;
  delete state.film;
  state.damage = createDamageState();
  for (const id of WHEEL_IDS) state.wheels[id].temperatureC = 25;
  state.temperatureC = Math.min(state.temperatureC, 90);
  return true;
}
/** As new: no crash damage and no wear. */
export function restoreCondition(state: VehicleState): boolean {
  if (!restoreDamage(state)) return false;
  restoreWear(state);
  return true;
}
