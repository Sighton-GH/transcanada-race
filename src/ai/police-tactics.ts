/**
 * How police units work together to stop a car: a response level that follows the crimes, the part each unit plays, the rolling
 * block, boxing in, blockades and spike strips. Pure functions and values; the lifecycle that uses them is world-actors.ts. They
 * only choose places and speeds: tyres, engines and brakes are the same as everybody's, and no unit ever gains on a car by
 * anything but its own power. Values are game tuning in the outline of real practice, not police instructions.
 */
import type { PursuitDifficulty } from '../race/types';
import { clamp } from '../race/random';
import type { WorldActorModel } from './actor-models';
import type { PoliceRole, RankedUnit } from './police-driving';

/** Pressure (0 to 100) from which each level of the response begins. */
export const LEVEL_HEAT = [25, 40, 55, 70, 85] as const;
export type ResponseLevel = 0 | 1 | 2 | 3 | 4 | 5;
/**
 * 1 patrol cars. 2 more of them, motorcycles, and cars ahead that slow down in front. 3 fast cars and the helicopter.
 * 4 police vans, blockades and spike strips. 5 SWAT trucks and armoured vehicles as well.
 */
export function responseLevel(heat: number): ResponseLevel { let level = 0; for (const from of LEVEL_HEAT) if (heat >= from) level++; return level as ResponseLevel; }
/** Units on the road at each level, 0 first. A long record of crimes can call for more at the lower levels, never for more than the last. */
export const LEVEL_UNITS: Record<PursuitDifficulty, readonly number[]> = { relaxed: [0, 1, 2, 3, 4, 6], balanced: [0, 1, 2, 4, 6, 9], relentless: [0, 1, 3, 5, 8, 12] };
/** Share of the usual wait before the next unit is sent. */
export function dispatchPace(level: ResponseLevel): number { return 1 - .13 * Math.max(0, level - 1); }

export const TACTICS = {
  /**
   * follow: seconds of road the unit on the tail leaves. brakeMps2: how a rolling block slows down. stagger: metres along the road
   * between two cars that block side by side, which is the way through between them.
   */
  relaxed: { follow: .8, brakeMps2: .9, stagger: 34, blockadeEveryS: 120, stripEveryS: 110 },
  balanced: { follow: .55, brakeMps2: 1.5, stagger: 26, blockadeEveryS: 80, stripEveryS: 75 },
  relentless: { follow: .4, brakeMps2: 2.2, stagger: 17, blockadeEveryS: 55, stripEveryS: 50 },
} as const satisfies Record<PursuitDifficulty, object>;

/** How many units slow down side by side in front. The first shares the player's lane, the next take the lanes beside it; one lane is always left. */
export function blockingUnits(difficulty: PursuitDifficulty, level: ResponseLevel, lanes: number): number {
  const most = difficulty === 'relaxed' ? level >= 4 ? 2 : level >= 2 ? 1 : 0 : difficulty === 'balanced' ? level >= 3 ? 2 : level >= 2 ? 1 : 0 : level >= 3 ? 3 : level >= 2 ? 2 : 1;
  return Math.min(most, Math.max(1, lanes - 1));
}
export interface TacticalUnit extends RankedUnit {
  heavy?: boolean;
  /** In the lane of the car it chases. */
  inLane?: boolean;
}
/**
 * Who does what. Behind: the nearest on the tail, the next two beside the car, the others queued. When nobody is in front to slow it
 * down and there are two or more behind, the nearest drives past to do so and the next takes the tail. In front: up to `block` units
 * slow down together, led by the one in the car's own lane; the others wait further on.
 */
export function assignParts(units: readonly TacticalUnit[], block: number, mayPass: boolean, quarryMps = 45): Map<string, { role: PoliceRole; rank: number }> {
  const parts = new Map<string, { role: PoliceRole; rank: number }>(), byId = (a: RankedUnit, b: RankedUnit) => a.id < b.id ? -1 : 1;
  const behind = units.filter(u => u.gapM > 0).sort((a, b) => a.gapM - b.gapM || byId(a, b)), ahead = units.filter(u => u.gapM <= 0).sort((a, b) => b.gapM - a.gapM || byId(a, b));
  const pacers = ahead.filter(u => !u.rider), lead = pacers.find(u => u.inLane && u.gapM > -140) ?? pacers[0];
  let pacing = 1, near = false;
  ahead.forEach((u, rank) => {
    const pace = !u.rider && block > 0 && (u === lead || pacing < block);
    // One that the car reaches within some seconds is there in time; nobody needs to pass for it.
    if (pace && u.gapM > -clamp(quarryMps * 8, 100, 320)) near = true;
    parts.set(u.id, { role: pace ? 'pace' : 'hold', rank: u === lead ? 0 : pace ? pacing++ : rank });
  });
  const past = mayPass && block > 0 && !near && behind.length > 1 ? behind.find(u => !u.rider && !u.heavy && u.gapM < 260) : undefined;
  let rank = 0;
  for (const u of behind) {
    if (u === past) { parts.set(u.id, { role: 'overtake', rank: 0 }); continue; }
    parts.set(u.id, { role: rank === 0 ? 'tail' : rank < 3 ? 'wing' : 'support', rank }); rank++;
  }
  return parts;
}

export interface TacticInput {
  role: PoliceRole; rank: number; difficulty: PursuitDifficulty;
  /** Centre to centre, positive when the unit is behind; metres between the two middles when they touch. */
  gapM: number; bumpersM: number;
  speedMps: number; quarryMps: number; topMps: number; patrolMps: number; grip: number;
  /** Somebody has eyes on the car. */
  inSight: boolean;
  /** The unit stands clear of the car's own path, so it can draw level. */
  clear: boolean; rider: boolean;
  /** Speed the rolling block has come down to so far; absent before it began. */
  blockMps?: number; dt: number;
}
/** The nearest a unit follows: a length or two plus what the tyres need at this speed. */
export function followM(i: Pick<TacticInput, 'role' | 'rank' | 'difficulty' | 'quarryMps' | 'grip'>): number {
  const lead = 3.5 + i.quarryMps * TACTICS[i.difficulty].follow / clamp(i.grip, .4, 1);
  return i.role === 'support' ? lead + (i.rank - 1) * (11 + i.quarryMps * .35) : i.role === 'tail' ? lead : lead + 5;
}
/** Speed for a unit behind the car. */
export function behindMps(i: TacticInput): number {
  const { gapM: gap, quarryMps: quarry, topMps: top } = i, grip = clamp(i.grip, .3, 1);
  // Where the car was last seen, with nobody there: look around, no faster than the street allows.
  if (!i.inSight && gap < 60) return Math.min(top, i.patrolMps * .8);
  // Beside the car or on the way past it, there is nothing in front to run into.
  if (i.clear && gap < 60 && quarry < top - 2) {
    if (i.role === 'overtake') return Math.min(top, quarry + 9);
    if (i.role === 'wing') return clamp(quarry + (gap - (i.rider ? 7 : 1.5)) * .45, Math.max(0, quarry - 6), Math.min(top, quarry + 7));
  }
  const follow = i.bumpersM + followM(i), closing = gap > 140 + follow ? top : clamp(quarry + (gap - follow) * .35, 0, top);
  // Never faster than it could stop from, should the car in front brake as hard as it can.
  const room = gap - i.bumpersM - 2 - Math.max(0, i.speedMps - quarry) * .35 - (i.role === 'tail' ? 0 : 3);
  return Math.min(closing, Math.sqrt(Math.max(0, 2 * 7 * grip * room + quarry * quarry * 7 / 8)));
}
/** How far ahead a waiting unit starts to gather speed, so that the car comes up behind it at a small difference in speed instead of flying past. */
export function meetM(quarryMps: number, guided: boolean): number { return 60 + quarryMps * (guided ? 1.2 : .7) + .075 * quarryMps * quarryMps; }
/** Speed for a unit in front. It never drives away from the car: far off it waits on the shoulder, then it lets the car come up, and slows down with it to a stop. */
export function aheadMps(i: TacticInput & { guided: boolean }): { speedMps: number; blockMps?: number; waits?: boolean } {
  const ahead = -i.gapM, quarry = i.quarryMps;
  if (quarry < 1.5) return { speedMps: 0, blockMps: 0 };
  const stagger = i.role === 'pace' ? i.rank * TACTICS[i.difficulty].stagger : 0, room = ahead - i.bumpersM - stagger, meet = meetM(quarry, i.guided) + stagger;
  if (!i.inSight || ahead > meet) return { speedMps: 0, waits: true };
  if (i.role !== 'pace') return { speedMps: Math.min(i.topMps, quarry * .8) };
  // Level with it in another lane there is nothing to slow down: draw ahead first, then move across and start again.
  if (i.clear && i.rank === 0 && quarry > 10 && room < 32 && quarry < i.topMps - 4) return { speedMps: Math.min(i.topMps, quarry + 7) };
  const near = 22 + quarry * .8;
  // The further ahead, the more slowly it goes, so that the car is not kept waiting for its block.
  if (room > near && i.blockMps === undefined) return { speedMps: Math.min(i.topMps, quarry - clamp((room - near) * .16, quarry * .14, Math.max(quarry * .14, Math.min(quarry * .5, 12)))) };
  const block = Math.max(0, Math.min(i.blockMps ?? Math.min(i.speedMps, quarry), i.topMps) - TACTICS[i.difficulty].brakeMps2 * i.dt);
  // The driver behind can always stop in time: no slower than a car braking at half its grip could match in the room there is.
  const least = quarry - Math.sqrt(2 * 5 * clamp(i.grip, .3, 1) * Math.max(0, room - 3 - quarry * .2));
  return { speedMps: Math.min(i.topMps, Math.max(block, least)), blockMps: block };
}
/** How far a unit in front of a stopped car may back up to it, metres between the bumpers when it stops, and its pace. */
export const BACK_UP = { fromM: 420, stopM: 5 } as const;

/** What a blockade and a spike strip need of the road. */
export const BLOCKADE = { leadM: 1000, leadS: 13, searchM: 700, stepM: 50, straightM: 260, turnRad: .32, gradeMost: .06, spareS: 60, passedM: 90 } as const;
/** Vehicles for a blockade: police vans at level 4, SWAT trucks and armoured vehicles at level 5. */
export function blockadeModel(level: ResponseLevel, pick: number): WorldActorModel | undefined {
  return level >= 5 ? pick < .5 ? 'police-swat' : 'police-armoured' : level >= 4 ? 'police-van' : undefined;
}
/** Lanes that stay open at a blockade: never all shut. `pick` 0 to 1 says which. */
export function openLane(lanes: number, pick: number): number { return Math.min(lanes - 1, Math.floor(pick * lanes)); }
/** How far to turn a vehicle across the road so that it fills `roomM` of it. */
export function crosswiseRad(lengthM: number, widthM: number, roomM: number): number {
  let low = 0, high = Math.atan2(lengthM, widthM); if (lengthM * Math.sin(high) + widthM * Math.cos(high) <= roomM) return high;
  for (let i = 0; i < 24; i++) { const mid = (low + high) / 2; if (lengthM * Math.sin(mid) + widthM * Math.cos(mid) > roomM) high = mid; else low = mid; }
  return low;
}
export function isHeavy(model: string): boolean { return model === 'police-van' || model === 'police-swat' || model === 'police-armoured'; }

/** Metres a driver needs from first seeing a blockade or a strip to standing still before it, on a road with this grip. */
export function warningDistance(speedMps: number, grip: number): number { const v = Math.max(0, speedMps); return 70 + v * 2.5 + v * v / (10 * clamp(grip, .18, 1)); }
/** Speed of a racer on the way to the open lane of a blockade: slow enough to stop behind whoever is still in it (`hold`), else through it at 50 km/h. */
export function fieldSpeed(distanceM: number, grip: number, hold: boolean): number {
  return Math.sqrt((hold ? 0 : 196) + 2 * 3.8 * clamp(grip, .18, 1) * Math.max(0, distanceM - (hold ? 25 : 12)));
}
