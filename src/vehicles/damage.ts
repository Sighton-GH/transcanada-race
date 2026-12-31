import { WHEEL_IDS, type DamageState, type Vec3, type VehicleState } from './types';
import { getVehicleDefinition } from './definitions';
import { cancelService } from './service';
import { damageScore } from './limp';
import { restoreWear } from './wear';
import { updateTotalled, type TotalledCause } from './totalled';

export function createDamageState(): DamageState {
  return { structure: 0, body: 0, powertrain: 0, cooling: 0, brakes: 0, aero: 0,
    suspension: 0, wheels: { frontLeft: 0, frontRight: 0, rearLeft: 0, rearRight: 0 } };
}
export interface CollisionEvent {
  /** Damage this step of a crash adds, 0 to 1 and more, already judged by angle and energy (contact.ts). Without it, `deltaVMps` alone decides. */
  increment?: number;
  /** Where along the car it was hit, -.5 at the tail to .5 at the nose; the nearer wheels suffer more. */
  along?: number;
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
  // A scuff along a barrier is no reason to switch anything off.
  if (event.increment === undefined || event.increment > .002) { state.cruiseActive = false; state.cruiseIntegral = 0; cancelService(state, 'Service interrupted by collision'); }
  // Bumps below about 10 km/h of velocity change leave no structural mark.
  const severity = event.increment ?? Math.min(1, Math.max(0, event.deltaVMps - 2.8) ** 2 / 900);
  if (severity <= 0 && !event.rollOver) return null;
  const d = state.damage;
  // A single durability pool pays for each hit, including rolls that do not stop the car.
  const impact = event.increment !== undefined ? event.increment * .42 : Math.max(0, event.deltaVMps - 2.8) ** 2 / 2600;
  const roll = event.rollOver ? .06 + Math.min(.34, Math.max(0,event.rollOverSpeedMps ?? 0) / 150) : 0;
  d.loss = Math.min(1, damageScore(d) + impact + roll);
  const add = (key: Exclude<keyof DamageState, 'wheels' | 'loss' | 'dents' | 'loose' | 'flats'>, amount: number) => { d[key] = Math.min(1, d[key] + amount); };
  add('structure', severity * 0.85 + (event.rollOver ? 0.06 : 0));
  add('body', severity * 1.2 + (event.rollOver ? 0.15 : 0));
  add('aero', severity * 0.8);
  add('suspension', severity * (event.side === 'bottom' ? 1.3 : 0.45));
  // Engine and radiator suffer at their own end of the car; a hit on the doors hardly reaches them.
  const measured = event.increment !== undefined && (event.side === 'left' || event.side === 'right');
  add('powertrain', severity * (event.side === 'rear' ? 0.9 : measured ? .08 : 0.35));
  add('cooling', severity * (event.side === 'front' ? 0.95 : measured ? .05 : 0.2));
  add('brakes', severity * 0.15);
  for (const wheel of WHEEL_IDS) {
    const hit = event.side === 'bottom' || (event.side === 'front' && wheel.startsWith('front')) || (event.side === 'rear' && wheel.startsWith('rear')) || (event.side === 'left' && wheel.endsWith('Left')) || (event.side === 'right' && wheel.endsWith('Right'));
    const near = event.along === undefined || !measured ? 1 : Math.min(1, Math.max(.3, .65 + (wheel.startsWith('front') ? 1 : -1) * event.along)), increase = severity * (hit ? near : .12);
    if (d.flats?.[wheel] !== undefined) { d.flats[wheel] = Math.min(1, d.flats[wheel]! + increase); d.wheels[wheel] = Math.max(d.wheels[wheel], d.flats[wheel]!); }
    else d.wheels[wheel] = Math.min(1, d.wheels[wheel] + increase);
  }
  return updateTotalled(state, event);
}
/** Places where the body can be pushed in: five across by nine along, and the roof. */
export const DENT_ACROSS = 5, DENT_ALONG = 9, DENT_ROOF = DENT_ACROSS * DENT_ALONG;
/** Where a blow marks the body. */
export interface Dent {
  /** From the car's centre of mass. */
  at: Readonly<Vec3>;
  /** The side that was hit; 'bottom' for something that comes down on the roof, or a road under a car on its back. */
  side: CollisionEvent['side'];
  /** Change of speed into the thing, m/s, and the damage it did. */
  dv: number; increment: number;
  /** A tree or a post goes in at one place, a wall or another car over the whole width. */
  narrow?: boolean;
}
/** Marks the body where it was hit. */
export function dentBody(state: VehicleState, { at, side, dv, increment, narrow }: Dent): void {
  const depth = dv * .004 + Math.min(1, increment * 2.4); if (depth < 1e-4) return;
  const def = getVehicleDefinition(state.definitionId), cell = (v: number, count: number) => Math.max(0, Math.min(count - 1, Math.round((v + .5) * (count - 1))));
  const grid = state.damage.dents ??= Array<number>(DENT_ROOF + 1).fill(0), press = (i: number, by: number) => { grid[i] = Math.min(1, grid[i]! + by); };
  if (side === 'bottom') { press(DENT_ROOF, depth); return; }
  // The place that touched can read well inside the car, for what was hit went that deep in this step: the side it came from is known.
  const across = side === 'left' ? 0 : side === 'right' ? DENT_ACROSS - 1 : cell(at.x / def.widthM, DENT_ACROSS), along = side === 'rear' ? 0 : side === 'front' ? DENT_ALONG - 1 : cell(at.z / def.lengthM, DENT_ALONG);
  if (side === 'left' || side === 'right') { press(across + DENT_ACROSS * along, depth); return; }
  for (let x = 0; x < DENT_ACROSS; x++) { const share = Math.max(0, 1 - Math.abs(x - across) * (narrow ? .6 : .2)); if (share) press(x + DENT_ACROSS * along, depth * share); }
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
  delete state.collapse;
  for (const id of WHEEL_IDS) state.wheels[id].temperatureC = 25;
  state.temperatureC = Math.min(state.temperatureC, 90);
  return true;
}
/**
 * Part of a repair: everything that crash damage did goes down to `keep` (0 to 1) of what it was, so half the work mends half
 * of each thing: the parts, the dents, the crushed ends, the leak and the coolant that ran out, flat tyres and the heat of the
 * engine. Only what cannot be half done waits for the end (restoreDamage): a fired airbag, and the last of a flat tyre.
 */
export function mendDamage(state: VehicleState, keep: number): void {
  const d = state.damage, loss = damageScore(d) * keep;
  for (const key of ['structure', 'body', 'powertrain', 'cooling', 'brakes', 'aero', 'suspension'] as const) d[key] *= keep;
  for (const wheel of WHEEL_IDS) {
    d.wheels[wheel] *= keep;
    if (d.flats?.[wheel] !== undefined) d.flats[wheel] = d.flats[wheel]! * keep;
    state.wheels[wheel].temperatureC = 25 + (state.wheels[wheel].temperatureC - 25) * keep;
  }
  d.loss = loss;
  if (d.dents) d.dents = d.dents.map(depth => depth * keep);
  const z = state.collapse, film = state.film;
  if (z) { z.front *= keep; z.rear *= keep; z.left *= keep; z.right *= keep; z.coolant = 1 - (1 - z.coolant) * keep; }
  if (film) { film.dirt *= keep; film.snow *= keep; film.bonnet *= keep; }
  if (state.temperatureC > 90) state.temperatureC = 90 + (state.temperatureC - 90) * keep;
}
/** As new: no crash damage and no wear. */
export function restoreCondition(state: VehicleState): boolean {
  if (!restoreDamage(state)) return false;
  restoreWear(state);
  return true;
}
