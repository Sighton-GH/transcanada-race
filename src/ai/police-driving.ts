/**
 * Fictional pursuit driving choices, as pure functions: which part a unit plays, which lane it aims for
 * and the speed it asks for. They only produce requests; the shared tyre model, the unit's own engine
 * and brakes and routeFollowingControl decide what it achieves. All values are game tuning, not real
 * policing practice. The lifecycle that uses them is src/ai/world-actors.ts.
 */
import type { RouteFollowerObstacle } from './physical-agents';
import { clamp } from '../race/random';

/** Where the police believe a car is: exact while someone can see it, an extrapolation once nobody can. */
export interface PoliceContact {
  progressM: number; lateralM: number; speedMps: number;
  /** Seconds since a unit, the helicopter or a passing driver last had eyes on the car. */
  ageS: number;
}
/** Units carry on as if they still see the car for this long, so a sign or a crest does not break a chase. */
export const CONTACT_FRESH_S = 1.5;
/** Longest stretch the police assume a lost car simply drove on for. */
const EXTRAPOLATE_S = 75;
/** A racer who drops out of sight is assumed to be driving on at no less than this; one last seen all but stopped, to be still there for a while. */
const ASSUMED_MPS = 32, STOPPED_MPS = 6, STAYED_S = 20;
export function contactEstimate(contact: PoliceContact): { progressM: number; lateralM: number; speedMps: number; fresh: boolean } {
  const stayedS = contact.speedMps < STOPPED_MPS ? STAYED_S : 0, moving = contact.ageS >= stayedS, speedMps = moving ? Math.max(ASSUMED_MPS, contact.speedMps) : contact.speedMps;
  return { progressM: contact.progressM + (moving ? speedMps * Math.min(contact.ageS - stayedS, EXTRAPOLATE_S) : 0), lateralM: contact.lateralM, speedMps, fresh: contact.ageS <= CONTACT_FRESH_S };
}

/** How far a unit can make a car out along the road in clear air, metres; fog shortens it. */
export const SIGHT_M = { patrol: 200, responding: 320 } as const;
export function sightRangeM(responding: boolean, fog: number): number { return (responding ? SIGHT_M.responding : SIGHT_M.patrol) * (1 - .65 * clamp(fog, 0, 1)); }

/** A stable 0..1 number for a unit, so reactions differ between units but repeat exactly between runs. */
export function unitHash(id: string): number {
  let h = 2166136261; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0) / 4294967296;
}
/** Seconds between the call and the driver acting on it: short with the car in view, longer when it comes over the radio. */
export function reactionS(id: string, sawIt: boolean): number { return sawIt ? .8 + unitHash(id) * .9 : 2.5 + unitHash(id) * 3; }

/**
 * The part each unit plays (police-tactics.ts says who gets which): tail (right behind the car), wing (beside it), support (queued
 * behind), overtake (driving past to slow down in front), pace (in front, slowing down) and hold (in front, waiting further on).
 */
export type PoliceRole = 'tail' | 'wing' | 'support' | 'overtake' | 'hold' | 'pace';
export interface RankedUnit { id: string; gapM: number;
  /** A motorcycle: it follows and watches, but never puts its rider in front of a car. */
  rider?: boolean }
/** A unit in front of the car keeps at least this speed past roadworks and crash scenes, and from this far before to this far beyond them. */
export const SCENE_PASS_MPS = 20, SCENE_CLEAR_M = 200;
/** A unit this far behind a car it cannot match has lost it: it drops out, and one further along takes over. */
export const LEFT_BEHIND_M = 900;
export function leftBehind(gapM: number, quarryMps: number, unitMps: number, topMps: number): boolean {
  return gapM > LEFT_BEHIND_M && quarryMps > topMps * .92 || gapM > LEFT_BEHIND_M * 1.5 && quarryMps > unitMps;
}
export type PoliceModel = 'police-sedan' | 'police-electric' | 'police-interceptor' | 'police-motorcycle';
/**
 * Which car answers: ordinary patrol cars for ordinary chases, the fast ones once the player outruns those or the chase
 * has grown. Riders come out on dry or damp roads only, and one, or two in the largest chases. `pick` and `kind` are 0 to 1.
 */
export function responseModel(i: { called: boolean; quarryMps: number; heat: number; roadGrip: number; riders: number; units: number; pick: number; kind: number }): PoliceModel {
  const patrol: PoliceModel = i.pick < .45 ? 'police-electric' : 'police-sedan'; if (!i.called) return patrol;
  const fast = i.quarryMps > 52 || i.heat >= 50, rider = i.roadGrip >= .65 && i.riders < Math.max(1, Math.floor(i.units / 3));
  if (rider && i.kind < (fast ? .4 : .3)) return 'police-motorcycle';
  return fast ? 'police-interceptor' : patrol;
}
/** Seconds after a call before the first extra unit joins from out of view, and between later ones; quicker with the helicopter guiding them. */
export const RESPONSE_TIMING = { relaxed: { firstS: 10, nextS: 12 }, balanced: { firstS: 6, nextS: 7 }, relentless: { firstS: 3.5, nextS: 5 } } as const;
export const AIR_GUIDED_TIMING = .6;
/** Whether the unit in front may move into the car's lane: never closer than a clear four seconds from contact, and more the faster the car comes, so it always has room to react. */
export function mayPaceLane(aheadM: number, quarryMps: number, unitMps: number): boolean {
  const closing = quarryMps - unitMps;
  return aheadM > 30 && (closing <= 0 || aheadM / closing > 4 + closing * .15);
}
/** Whether the car comes so fast, and is so near, that the unit in front must not change lanes any more: whoever is about to pass has to be able to rely on the way it has chosen. */
export function holdsLane(aheadM: number, quarryMps: number, unitMps: number): boolean {
  const closing = quarryMps - unitMps; return aheadM > 0 && closing > 8 && aheadM / closing < 4 + closing * .15;
}

export interface LanePick {
  id: string; progressM: number; lateralM: number; speedMps: number; widthM: number; lengthM: number;
  /** Where it would like to be, and the lane centres (slow lane first) and shoulder it may use instead. */
  goalM: number; lanesM: readonly number[]; shoulderM?: number;
  /** Cars further ahead than this do not matter (the one being chased is there). */
  horizonM: number; topMps: number;
  /** The car being chased: never a car to overtake, but never one to steer into either. */
  quarryId?: string;
}
/** The lateral offset to aim for: the wanted one if it is open, else the nearest open lane, else the shoulder. */
export function pickLane(p: LanePick, others: readonly RouteFollowerObstacle[]): number {
  const near = others.filter(o => o.id !== p.id && o.direction === 1 && Math.abs(o.progressM - p.progressM) < 260);
  const width = (o: RouteFollowerObstacle) => (o.widthM + p.widthM) / 2;
  // Other units at about the same pace are not overtaken: their parts already give each its own place.
  const slowInLane = (lane: number) => near.some(o => {
    const ahead = o.progressM - p.progressM;
    return o.id !== p.quarryId && !(o.id.startsWith('police-') && o.speedMps > Math.max(3, p.speedMps - 6)) && ahead > 0 && ahead < Math.min(p.horizonM, 25 + p.speedMps * 2.5 + Math.max(0, p.speedMps - o.speedMps) * 2) && o.speedMps < p.topMps - 3 && Math.abs(o.laneOffsetM - lane) < width(o) + .35;
  });
  const acrossMps = laneChangeMps(p.speedMps), alongside = (lane: number) => near.some(o => {
    const between = Math.abs(o.laneOffsetM - lane) >= width(o) + .45;
    if (between && !((o.laneOffsetM - p.lateralM) * (o.laneOffsetM - lane) < 0)) return false;
    if (Math.abs(o.laneOffsetM - p.lateralM) < width(o) - .2) return false; // Already in line with it: moving out is what clears it.
    const gap = o.progressM - p.progressM, lengths = (o.lengthM + p.lengthM) / 2;
    // One in a lane on the way there has to be far enough ahead to pass behind it at this speed, or the unit comes up behind it half-way across and has to brake.
    const closingS = between ? Math.max(1, (Math.abs(o.laneOffsetM - p.lateralM) + width(o)) / acrossMps) : 1;
    return gap < lengths + 4 + Math.max(0, p.speedMps - o.speedMps) * closingS && gap > -lengths - 4 - Math.max(0, o.speedMps - p.speedMps) * 1.5;
  });
  const open = (lane: number) => !slowInLane(lane) && !alongside(lane);
  if (open(p.goalM)) return p.goalM;
  const lanes = [...p.lanesM].sort((a, b) => Math.abs(a - p.lateralM) - Math.abs(b - p.lateralM) || b - a), found = lanes.find(open);
  if (found !== undefined) return found;
  if (p.shoulderM !== undefined && open(p.shoulderM)) return p.shoulderM;
  // Nowhere is open: stay in the present lane behind whatever is there.
  return alongside(p.goalM) ? lanes[0] ?? p.lateralM : p.goalM;
}
/** How fast a driver crosses the road when changing lanes. */
function laneChangeMps(speedMps: number): number { return Math.min(2.4, .5 + Math.abs(speedMps) * .12); }
/** Moves a lateral aim point towards its goal the way a driver changes lanes, not in one step. */
export function easeLateral(currentM: number, goalM: number, speedMps: number, dt: number): number {
  const step = laneChangeMps(speedMps) * dt;
  return currentM + clamp(goalM - currentM, -step, step);
}

export interface YieldInput { baseM: number; slowLaneM: number; pavedRightM: number; widthM: number; slowLaneClear: boolean }
/** How far an ordinary driver moves over for a siren behind: into the slow lane if it is free, else to the right edge of their own. */
export function yieldOffsetM(i: YieldInput): number {
  if (i.baseM < i.slowLaneM - .5) return i.slowLaneClear ? i.slowLaneM - i.baseM : 0;
  return clamp(i.pavedRightM - i.widthM / 2 - .3 - i.baseM, 0, 1.7);
}
/** Distance behind at which this driver notices the siren and lights. */
export function yieldNoticeM(id: string, unitMps = 0): number { return (90 + unitHash(id) * 70) * Math.max(1, unitMps / 35); }

