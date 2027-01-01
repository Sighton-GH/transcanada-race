import {repairNeed,raceForm,repairStop,wakeShare} from './racing-craft';
import type { PursuitDifficulty, RivalState, RivalTraits, RouteMetadata } from '../race/types';
import { clamp } from '../race/random';
import { INTERVAL_CHECKPOINT_M } from '../race/checkpoints';
import { createVehicleState, getVehicleDefinition, requestService, stepVehicle, VEHICLE_FIXED_DT } from '../vehicles';
import type { TrafficAgent } from './traffic';
import { rivalCruiseSpeedMps, rivalForm, rivalFuelPace, rivalRoadLimitMps, rivalTrafficFactor, styleOf } from './rival-pace';

const CAST: ReadonlyArray<readonly [string, string, string, string, RivalTraits]> = [
  ['mara-vale', 'Mara Vale', 'An independent chassis engineer who trusts a patient line more than bravado.', '#d9e5e8', { pace: .84, caution: .92, efficiency: .94, consistency: .97 }],
  ['noah-chen', 'Noah Chen', 'A quiet endurance specialist recording one last coast-to-coast journey.', '#9bdbcf', { pace: .82, caution: .9, efficiency: .98, consistency: .94 }],
  ['ines-morin', 'Inès Morin', 'A precision driver with an exact memory for every mistake and every promise.', '#efd19b', { pace: .91, caution: .86, efficiency: .88, consistency: .98 }],
  ['ari-bell', 'Ari Bell', 'A former hill-climb technician determined to finish on their own terms.', '#a8c7ef', { pace: .88, caution: .87, efficiency: .86, consistency: .91 }],
  ['sana-malik', 'Sana Malik', 'An electric-drivetrain developer whose calm radio manner steadies the field.', '#9ce1b4', { pace: .86, caution: .93, efficiency: .99, consistency: .96 }],
  ['luca-roy', 'Luca Roy', 'A confident newcomer learning that a long journey rewards restraint.', '#ed927e', { pace: .94, caution: .73, efficiency: .78, consistency: .82 }],
  ['jules-hart', 'Jules Hart', 'A documentary sound recordist collecting the voices of a changing landscape.', '#d0b2ed', { pace: .79, caution: .96, efficiency: .91, consistency: .93 }],
  ['elias-reed', 'Elias Reed', 'A mechanical restorer keeping an old promise to a friend at the other coast.', '#d3c8a4', { pace: .83, caution: .9, efficiency: .92, consistency: .91 }],
  ['mei-park', 'Mei Park', 'A simulation engineer who has decided the road deserves the last word.', '#85bbd6', { pace: .9, caution: .89, efficiency: .95, consistency: .96 }],
  ['ren-mercer', 'Ren Mercer', 'An exacting strategist whose competitive edge hides an unexpectedly generous spirit.', '#b5b9ca', { pace: .93, caution: .84, efficiency: .93, consistency: .94 }],
  ['ava-desrosiers', 'Ava Desrosiers', 'A designer fascinated by the places between the familiar destinations.', '#c3d887', { pace: .85, caution: .91, efficiency: .9, consistency: .92 }],
  ['theo-north', 'Theo North', 'A veteran test driver who measures success by bringing a car home intact.', '#839bba', { pace: .87, caution: .98, efficiency: .97, consistency: .99 }],
  ['leila-stone', 'Leila Stone', 'A bold competitor rebuilding trust after an earlier race went wrong.', '#df9db7', { pace: .95, caution: .8, efficiency: .85, consistency: .88 }],
  ['owen-sato', 'Owen Sato', 'A tire specialist with a gift for finding rhythm when conditions change.', '#b4d2cb', { pace: .89, caution: .92, efficiency: .93, consistency: .95 }],
  ['celia-brooks', 'Celia Brooks', 'The organizer, racing beside the people whose stories made this journey possible.', '#e1bd83', { pace: .88, caution: .9, efficiency: .94, consistency: .97 }],
];
export const RIVAL_HISTORY_LIMIT = 64;
export function addRivalHistory(rival: RivalState, kind: string, detail: string): void {
  rival.history.push({ kind, detail, elapsedS: rival.elapsedS, progressM: rival.progressM });
  if (rival.history.length > RIVAL_HISTORY_LIMIT) rival.history.splice(0, rival.history.length - RIVAL_HISTORY_LIMIT);
}
/**
 * How hard the field is to beat, by the run's difficulty preset (07-POLICE-AI: the presets are challenge
 * parameters, not only police tuning). Applied once when the field is created and then kept in the
 * campaign state, so it is a static field: no catch-up, no rubber-banding, and a restored save races the
 * same field it was saved with. A maxed driver finishes the stage in about 13,150 s, so at 1 the quickest
 * rival is within half a percent of that ceiling and the player must be near-perfect for four hours.
 */
export const FIELD_PACE_SCALE: Readonly<Record<PursuitDifficulty, number>> = { relaxed: .88, balanced: 1, relentless: 1 };
/**
 * The preset a new race starts on is Rival (`balanced`), and it keeps a scale of exactly 1, so every race
 * that exists today is paced exactly as it was: the multiplication is by 1 and the traits are unchanged.
 * The scale only adds an easier option: Touring (`relaxed`) now eases the field as well as the pursuit.
 */
export function createRivals(vehicleIds: readonly string[], paceScale = 1): RivalState[] {
  if (vehicleIds.length === 0 || vehicleIds.some(id => !id)) throw new Error('At least one valid vehicle identifier is required');
  if (!Number.isFinite(paceScale) || paceScale <= 0 || paceScale > 1) throw new Error('The field pace scale must be above zero and at most one');
  return CAST.map(([id, name, bio, colour, traits], index) => {
    const vehicle = createVehicleState(vehicleIds[index % vehicleIds.length]!);
    vehicle.cosmetics.paint = colour;
    return ({
    id, name, bio, colour, traits: { ...traits, pace: traits.pace * paceScale }, carId: vehicleIds[index % vehicleIds.length]!,
    progressM: 0, speedMps: 0, lane: index % 2, energy: 1, energyUsed: 0,
    damage: 0, nitro: 100, elapsedS: 0, releaseS: 1.5 + index * 2.25,
    status: 'queued', maxSpeedMps: 75, accelerationMps2: 5.5,
    consumptionPerMetre: 1 / (310_000 + index * 6500), checkpointM: 0,
    serviceRemainingS: 0, nextServiceM: null, finishTimeS: null, history: [], vehicle,
  });});
}
/** Share of the tank or battery a rival wants left at the station after the next one, and its margin on what it has used so far. */
const FUEL_RESERVE = .1, FUEL_MARGIN = 1.15;
/** Below this share a rival stops at the next station whatever it has worked out. */
const FUEL_LOW = .25;
/**
 * The station a rival should stop at next, or null to drive past it: like the autopilot, it stops when what is left
 * would not reach the station after it (or the finish). Stations are up to 149 km apart, more than a quarter tank lasts.
 */
export function plannedStop(rival: Readonly<RivalState>, stations: readonly number[] | undefined, endM: number): number | null {
  const index = stations?.findIndex(m => m >= rival.progressM && m < endM) ?? -1;
  // Just filled up: a stretch longer than the tank must not hold it at the pumps for ever.
  if(index>=0&&repairNeed(rival,endM-rival.progressM)&&stations![index]!-rival.progressM<2400)return stations![index]!;
  if (index < 0 || rival.energy > .9) return null;
  const next = stations![index]!;
  if (rival.energy < FUEL_LOW) return next;
  const after = stations![index + 1], target = after !== undefined && after < endM ? after : endM;
  const driven = rival.vehicle.distanceM, perM = Math.max(rival.consumptionPerMetre, driven > 3000 ? rival.energyUsed / driven : 0);
  // Decide only on the way in, on what this race has really cost.
  return next - rival.progressM < 3000 && rival.energy - (target - rival.progressM) * perM * FUEL_MARGIN < FUEL_RESERVE ? next : null;
}
/** Speed a rival wants on the open road here: its own cruise, its form, and what its fuel allows. Shared by near and far driving. */
export function rivalOpenRoadMps(rival: Readonly<RivalState>, route: Pick<RouteMetadata, 'servicePointsM'>, endM: number, grip: number): number {
  const def = getVehicleDefinition(rival.carId), driven = rival.vehicle.distanceM;
  const next = rival.nextServiceM ?? route.servicePointsM?.find(m => m > rival.progressM + 3000 && m < endM) ?? endM;
  const fuel = driven > 3000 ? rivalFuelPace(rival.energy, rival.energyUsed / driven, Math.max(0, next - rival.progressM)) : 1;
  return rivalCruiseSpeedMps(def, rival.traits, grip, rival.vehicle.damage.powertrain) * rivalForm(rival.id, styleOf(rival), rival.progressM) * fuel * raceForm(rival,grip,0);
}
/** Whether a rival uses its nitro now, by the rule a player's nitro obeys: some room to speed up, a cool engine, and not run dry. */
export function rivalNitro(rival: Readonly<RivalState>, targetMps: number, throttle: number): boolean {
  const v = rival.vehicle, room = targetMps - v.speedMps;
  return throttle > .8 && v.temperatureC < 100 && v.speedMps > 15 && (v.nitroActive ? room > 1 && v.nitro > 1 : room > styleOf(rival).nitroRoomMps && v.nitro >= 40);
}
/** Same wheel/powertrain/resource integrator as the player, advanced at 120 Hz.
 * Navigation here is a one-dimensional route planner until near collision AI is attached: race
 * pace on the open road, slowing for bends (route.curvatureAt) and through civilian traffic.
 * It never reads the player's position: distance cannot cause hidden catch-up boosts.
 */
/** Out of sight, a rival takes the racing line only with no other rival this near (m); beside one it holds its lane, and the lane's pace. */
const FAR_ROOM_M = 60;
export function rivalHasRoom(rival: Pick<RivalState, 'id' | 'progressM'>, rivals: readonly RivalState[]): boolean {
  for (const other of rivals) if (other.id !== rival.id && Math.abs(other.progressM - rival.progressM) < FAR_ROOM_M) return false;
  return true;
}
export function stepRivals(rivals: RivalState[], dt: number, elapsedS: number, route: RouteMetadata, grip: number, physicalRivalIds?: ReadonlySet<string>, traffic?: readonly TrafficAgent[]): void {
  const end = Math.min(route.lengthM, route.availableLengthM);
  for (const rival of rivals) {
    rival.elapsedS = elapsedS;
    if (rival.status === 'finished' || rival.status === 'failed') continue;
    if (rival.status === 'queued') {
      if (elapsedS < rival.releaseS) continue;
      rival.status = 'racing'; addRivalHistory(rival, 'start', 'Joined the field from the start queue.');
    }
    const def = getVehicleDefinition(rival.carId);
    const vehicle = rival.vehicle;
    if (vehicle.destroyed) {
      rival.status = 'failed'; addRivalHistory(rival, 'retired', 'Vehicle could not continue.'); continue;
    }
    if (rival.nextServiceM === null) rival.nextServiceM = plannedStop(rival, route.servicePointsM, end);
    const chunks = physicalRivalIds?.has(rival.id) ? 0 : Math.max(1, Math.ceil(dt / VEHICLE_FIXED_DT - 1e-9));
    const step = chunks ? dt / chunks : 0;
    // Pace is planned once per frame: open-road speed, the next bends and the traffic ahead.
    let pace = chunks ? rivalOpenRoadMps(rival, route, end, grip) * rivalTrafficFactor(traffic, rival.progressM) : 0;
    if (chunks && route.curvatureAt) pace = Math.min(pace, rivalRoadLimitMps(rival, def, route.curvatureAt, rival.progressM, end, grip, !rivalHasRoom(rival, rivals)));
    if (chunks && route.laneClosures) {
      const closures = route.laneClosures, queue = (others: Parameters<typeof closures.queueMps>[3]): number => closures.queueMps(rival.progressM, rival.vehicle.speedMps, rival.id, others, 'rival');
      pace = Math.min(pace, closures.limitMps(rival.progressM, 1, 'rival'), queue(rivals.filter(r => r.status === 'racing').map(r => ({ id: r.id, progressM: r.progressM, speedMps: r.vehicle.speedMps, direction: 1 as const }))), traffic ? queue(traffic) : Infinity);
    }
    const style = styleOf(rival);
    for (let tick = 0; tick < chunks; tick++) {
      let target = pace;
      if (rival.nextServiceM !== null) target = Math.min(target, Math.sqrt(Math.max(0, 2 * 3 * (rival.nextServiceM - rival.progressM - .2))));
      target = Math.min(target, Math.sqrt(Math.max(0, 2 * 3 * (end - rival.progressM - .05))));
      const repairing=repairStop(rival,step);
      if(repairing)target=0;
      if (!repairing && rival.nextServiceM !== null && rival.nextServiceM - rival.progressM < .75 && Math.abs(vehicle.speedMps) < .4 && rival.status !== 'servicing') {
        if (requestService(vehicle, 'stationary')) {
          rival.status = 'servicing'; addRivalHistory(rival, 'service-start', 'Entered an authored stationary service point.');
        }
      }
      if (rival.status === 'servicing') target = 0;
      const error = target - vehicle.speedMps;
      const throttle = clamp(error * .35, 0, style.throttle);
      const brake = clamp(-error * .35, 0, 1);
      const beforeDistance = vehicle.distanceM;
      const resource = def.propulsion === 'electric' ? 'electric' as const : 'fuel' as const;
      let share=0;
      for(const ahead of rivals)if(ahead.lane===rival.lane&&ahead.status==='racing')share=Math.max(share,wakeShare(ahead.progressM-rival.progressM,0,vehicle.speedMps));
      if(share)vehicle.draft=share;else delete vehicle.draft;
      stepVehicle(vehicle, { throttle, brake, steer: 0, performanceMode: true, nitro: rivalNitro(rival, target, throttle) }, {
        grip,
        service: rival.status === 'servicing' ? { partnerPresent: true, resource, relativeSpeedMps: 0, distanceM: 0, atStation: true } : undefined,
      }, step);
      const distance = Math.min(Math.max(0, vehicle.distanceM - beforeDistance), Math.max(0, end - rival.progressM));
      rival.progressM += distance;
      if (rival.status === 'servicing' && vehicle.service.phase === 'complete') {
        rival.status = 'racing'; rival.nextServiceM = null;
        addRivalHistory(rival, 'service-end', 'Stationary replenishment complete.');
      }
    }
    rival.speedMps = vehicle.speedMps;
    rival.energy = def.propulsion === 'electric' ? clamp(vehicle.batteryKwh / def.batteryCapacityKwh, 0, 1) : clamp(vehicle.fuelL / def.fuelCapacityL, 0, 1);
    rival.energyUsed = def.propulsion === 'electric' ? vehicle.energyUsedKwh / def.batteryCapacityKwh : vehicle.fuelUsedL / def.fuelCapacityL;
    rival.damage = vehicle.damage.structure; rival.nitro = vehicle.nitro;
    rival.maxSpeedMps = def.stockTopSpeedMps;
    if (rival.energy <= 0 && Math.abs(rival.speedMps) < .2 && rival.status !== 'servicing') {
      rival.status = 'failed'; addRivalHistory(rival, 'retired', 'Energy depleted; recorded as a retirement.');
    }
    const offsetM = route.canonicalChainageOffsetM ?? 0;
    const canonicalCheckpointM = Math.floor((rival.progressM + offsetM) / INTERVAL_CHECKPOINT_M) * INTERVAL_CHECKPOINT_M;
    const checkpoint = canonicalCheckpointM - offsetM;
    if (checkpoint > rival.checkpointM) {
      rival.checkpointM = checkpoint; addRivalHistory(rival, 'checkpoint', `${canonicalCheckpointM / 1000} km checkpoint.`);
    }
    if (end - rival.progressM < .1 && route.complete && end === route.lengthM) {
      rival.status = 'finished'; rival.finishTimeS = elapsedS;
      addRivalHistory(rival, 'finish', 'Completed the verified canonical route.');
    }
  }
}
export function visibleRivals(rivals: readonly RivalState[], progressM: number, radiusM = 1500): readonly RivalState[] {
  return rivals.filter(r => r.status !== 'queued' && Math.abs(r.progressM - progressM) <= radiusM);
}
/** A visibility switch returns a detached state; it cannot teleport or reset resources. */
export function migrateRival(rival: RivalState): RivalState { return structuredClone(rival); }
