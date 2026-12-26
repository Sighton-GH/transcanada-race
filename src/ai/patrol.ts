import { trafficPerKm } from './traffic-density';
import { reactionS, unitHash } from './police-driving';
import type { PursuitDifficulty } from '../race/types';

export const DRIVING = {
  relaxed: { seconds: 60, reaction: 1.35, unseen: 18, throttle: .76, cornerGripFraction: .46, cornerLimitG: .5, brakeGripFraction: .36, previewMaxM: 400 },
  balanced: { seconds: 120, reaction: .85, unseen: 28, throttle: 1, cornerGripFraction: .62, cornerLimitG: .68, brakeGripFraction: .5, previewMaxM: 340 },
  relentless: { seconds: 200, reaction: .45, unseen: 45, throttle: 1, cornerGripFraction: .73, cornerLimitG: .8, brakeGripFraction: .59, previewMaxM: 480 },
};

export function patrolIntervalM(m: number): number {
  // Average encounter rates across section boundaries. Towns peak at 10, valley roads at 18.
  let rate = 0;
  for (let i = -4; i <= 4; i++) {
    const d = trafficPerKm(Math.max(0, m + i * 500));
    rate += d <= 10 ? 1/32 + (d - 2.5) / 7.5 * (1/3 - 1/32) : 1/8 + (d - 18) / 14 * (1/3 - 1/8);
  }
  return 9000 / rate;
}

export interface Chase {
  reason: 'speeding' | 'report' | 'incident';
  beganS: number; lastSeenS: number; untilS: number; gapM: number;
}
export function beginChase(id: string, level: PursuitDifficulty, now: number, reason: Chase['reason']): Chase {
  const seconds = DRIVING[level].seconds * (.9 + .2 * unitHash(id));
  return { reason, beganS: now, lastSeenS: reason === 'report' ? -1 : now, untilS: now + seconds, gapM: 0 };
}
export function reaction(id: string, level: PursuitDifficulty, direct: boolean) {
  return reactionS(id, direct) * DRIVING[level].reaction;
}
export function giveUp(chase: Chase, level: PursuitDifficulty, now: number, seen: boolean, gapM: number, damage: number) {
  if (seen) chase.lastSeenS = now;
  chase.gapM = gapM;
  return now >= chase.untilS || damage >= .8 || (chase.lastSeenS >= 0 && now - chase.lastSeenS > DRIVING[level].unseen) || gapM > 2400;
}
