/**
 * Which cars line up against the player (D39, 06-RACER-AI). The fifteen rivals drive the cars nearest the player's own in
 * pace over the stage, so the car chosen in the garage no longer decides the race: what separates the field is the drivers
 * (the cast in rivals.ts), and a slow car meets slow cars.
 */
import { VEHICLES } from '../vehicles';
import { castBySkill } from './rivals';

/**
 * Minutes each car takes from Horseshoe Bay to Banff with the same good driver (pace .9) on a dry, empty road, refuelling
 * included: the far-field simulation itself, run on 1 January 2027. The two electric cars were re-measured on this branch,
 * whose battery holds 260 kWh where that first run had 120: their rows were about eight minutes too slow and now carry the
 * branch's own figures, with the kestrel reproduced to 0.2% as the control. tests/field-pace.test.ts drives some of them
 * again. A new car, or a change to a car's engine, drag, tank or top speed, needs a new figure.
 */
export const STAGE_MINUTES: Readonly<Record<string, number>> = {
  'meridian-h': 221.8, 'northstar-rs': 222.7, 'boreal-absolut': 224.2, 'atlas-v16': 224.5, 'longbow-gt': 224.6, 'monarch-ss': 225.3,
  'vector-h': 230.6, 'kestrel-918': 231.8, 'vesper-e': 232.6, 'aurora-e': 233.8,
};
/** At most this many models in a field, and none this much quicker or slower than the player's car. */
const MODELS = 5, MOST_APART = .05;

/** Every car of the roster, quickest over the stage first. */
export function fieldPaceOrder(ids: readonly string[] = VEHICLES.map(car => car.id)): string[] {
  return [...ids].sort((a, b) => STAGE_MINUTES[a]! - STAGE_MINUTES[b]! || (a < b ? -1 : a > b ? 1 : 0));
}

/** The models a field around `carId` is made of, nearest in pace first: the same model itself, then its neighbours on both sides. */
export function fieldModels(carId: string, ids?: readonly string[]): string[] {
  const order = fieldPaceOrder(ids), at = order.indexOf(carId), own = STAGE_MINUTES[carId];
  if (at < 0 || own === undefined) throw new Error(`No stage time for vehicle ${carId}`);
  // Centred on the player's car, then slid back inside the roster at either end.
  const from = Math.max(0, Math.min(order.length - MODELS, at - (MODELS - 1) / 2)), apart = (id: string) => Math.abs(STAGE_MINUTES[id]! / own - 1);
  return order.slice(from, from + MODELS).filter(id => apart(id) <= MOST_APART).sort((a, b) => apart(a) - apart(b));
}

/** A car for each rival, in the cast's order (createRivals). Dealt out by skill, so the best drivers have the cars most like the player's and every level of driver has a mix. */
export function fieldVehicleIds(carId: string): string[] {
  const models = fieldModels(carId), cars: string[] = [];
  castBySkill().forEach((driver, place) => { cars[driver] = models[place % models.length]!; });
  return cars;
}
