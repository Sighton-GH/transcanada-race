/**
 * Which lane a rival races in (06-RACER-AI, D39, G09): pure decisions from what a driver could see. It picks the lane that
 * lets it go fastest over the next few seconds, moves only where there is room beside and behind, and on a two-way road
 * borrows the oncoming lane only when it can be back well before anyone coming the other way.
 */
import type { RouteFollowerObstacle } from './physical-agents';

/** Seconds between looks. */
export const LANE_LOOK_S = .1;
export const RACING_LANES = {
  /** How far ahead it weighs up a lane: seconds of closing on a slower car, on top of a second and a half of road. */
  closingS: 5, roadS: 1.5, nearM: 40,
  /** A lane has to be this much faster (m/s) to be worth a move; the slow lane is taken back when it costs less than `keepRight`. */
  gainMps: 2.5, keepRightMps: 1,
  /** Seconds before it reconsiders after a move, and after coming back from the oncoming lane. */
  holdS: 1.2, returnHoldS: 1,
  /** Oncoming lane: seconds left over between being back and meeting someone, longest pass, and extra room to pull back in (m). */
  spareS: 2, passMaxS: 8, clearM: 14,
  /** Another car this near in length (m) counts as alongside, and one from behind in the same lane that is there within so many seconds. */
  besideM: 3, comesS: 1.5,
  /** Braking (m/s²) counted on from a faster car behind when coming back in front of it. */
  brakesMps2: 5,
} as const;

export interface RacingLaneState { index: number; offsetM: number; heldUntilS: number; decidedAtS: number;
  /** Beside its lane after a slide or a knock: it keeps to where it is, slowly, until there is room to come back in. */
  strayed?: boolean;
  /** Nobody near enough to share the road with: it may use the racing line. `line` (0 to 1) follows, so it moves over smoothly. */
  alone?: boolean; line?: number; usesLine?: boolean;
  /** Centre of the lane it has chosen (m). */
  goalM?: number;
  /** Lanes its side of the road had when it last looked. */
  own?: number }
/**
 * Part of the road that is shut, such as roadworks or a crash scene: from here to there along the road, and the strip across it
 * (metres from the centre line, positive right). Cones and tapers count as shut from where they start.
 */
export interface ClosedStretch { fromM: number; toM: number; leftM: number; rightM: number }
export interface RacingLaneView {
  defend?:boolean;
  id: string; progressM: number; lateralM: number; speedMps: number;
  /** Speed it would hold here with an empty road. */
  wantedMps: number;
  lengthM: number; widthM: number; elapsedS: number; closingMps2: number;
  /** Lane centres, positive right: this direction's `own` lanes from the slow one, then the oncoming lane beside them if it may be used. */
  lanesM: readonly number[]; own: number;
  /** Stretches it can see are shut. It leaves such a lane as soon as there is room, never moves into one, and waits before it otherwise. */
  closed?: readonly ClosedStretch[];
  /** Whether the road stays open enough to see this far ahead. */
  straightFor(metres: number, speedMps: number): boolean;
}

/** Updates `lane.index`. Returns the chainage to wait at behind a standing car until the oncoming lane is free, or null. */
export function chooseRacingLane(lane: RacingLaneState, view: RacingLaneView, obstacles: readonly RouteFollowerObstacle[]): number | null {
  const R = RACING_LANES, speed = view.speedMps, others = obstacles.filter(o => o.id !== view.id);
  const half = (o: RouteFollowerObstacle) => (view.lengthM + o.lengthM) / 2, inLane = (o: RouteFollowerObstacle, index: number) => {
    const clearM = (view.widthM + o.widthM) / 2 + .35, at = view.lanesM[index]!;
    return Math.abs(o.laneOffsetM - at) <= clearM || o.movingToM !== undefined && Math.abs(o.movingToM - at) <= clearM;
  };
  /** Metres to where the lane is shut (0 in it), or undefined while it is open as far as the driver looks ahead. */
  const sightM = R.nearM + speed * R.roadS + view.wantedMps * R.closingS, shutM = (index: number) => view.closed?.reduce<number | undefined>((near, c) => {
    const at = view.lanesM[index], clearM = view.widthM / 2 + .2, tail = view.progressM - view.lengthM / 2;
    if (at === undefined || at + clearM <= c.leftM || at - clearM >= c.rightM || c.toM < tail || c.fromM - view.progressM > sightM) return near;
    return Math.min(near ?? Infinity, Math.max(0, c.fromM - view.progressM));
  }, undefined);
  const ahead = (index: number) => others.filter(o => o.direction === 1 && inLane(o, index) && o.progressM > view.progressM && o.progressM - view.progressM < R.nearM + speed * R.roadS + Math.max(0, view.wantedMps - o.speedMps) * R.closingS);
  /** How fast the lane lets it go: the slowest car in reach, a little more for one still far off. */
  const pace = (index: number) => ahead(index).reduce((v, o) => Math.min(v, o.speedMps + Math.max(0, o.progressM - view.progressM - half(o) - 10) * .08), view.wantedMps);
  /** Room to move across: nobody beside, nobody closing from behind, and no car just ahead that it would run into while moving. */
  const room = (index: number) => others.every(o => {
    // Also whoever drives between here and that lane, on its way over itself perhaps: it would be crossed.
    const between = (o.laneOffsetM - view.lateralM) * (view.lanesM[index]! - o.laneOffsetM) > 0;
    if (o.direction !== 1 || !between && !inLane(o, index)) return true;
    const gap = o.progressM - view.progressM, closing = speed - o.speedMps;
    return gap > 0 ? gap > half(o) + 4 + Math.max(0, closing) * 1.3 : -gap > half(o) + 5 + Math.max(0, -closing) * 3.2;
  });
  lane.alone = !lane.strayed && lane.index < view.own && !view.lanesM.some((_, index) => index < view.own && shutM(index) !== undefined) && others.every(o => {
    const gap = o.progressM - view.progressM, closing = Math.max(0, gap > 0 ? view.wantedMps - o.speedMps * o.direction : o.speedMps - speed);
    return o.direction === -1 && view.lanesM.length > view.own || gap > R.nearM * 2 + speed * R.roadS + closing * R.closingS || gap < -R.nearM * 1.5 - closing * 5;
  });
  const aside = Math.abs(view.lateralM - lane.offsetM), outside = view.lateralM > view.lanesM[0]! + 1.7 || view.lateralM < view.lanesM[view.lanesM.length - 1]! - 1.7;
  if (lane.strayed || (lane.line ?? 0) < .05 && (outside && aside > 1.6 || aside > 2.6)) {
    // Nearest lane of its own side; in it already, it simply drives on.
    const away = (index: number) => Math.abs(view.lanesM[index]! - view.lateralM) + (shutM(index) === undefined ? 0 : 100);
    lane.index = view.lanesM.slice(0, view.own).reduce((best, _, index) => away(index) < away(best) ? index : best, 0);
    lane.strayed = Math.abs(view.lateralM - view.lanesM[lane.index]!) > 1.2 && !room(lane.index); lane.offsetM = view.lateralM; lane.heldUntilS = view.elapsedS + R.holdS; return null;
  }
  const last = view.own - 1, borrowed = lane.index > last, spare = view.lanesM.length > view.own && shutM(view.own) === undefined;
  /** Seconds until it would meet the nearest car coming the other way in the oncoming lane. */
  const meetS = (withinSpeed: number) => others.reduce((s, o) => {
    const gap = o.progressM - view.progressM; return o.direction === -1 && inLane(o, view.own) && gap > -half(o) - 4 ? Math.min(s, Math.max(0, gap - half(o)) / Math.max(1, withinSpeed + o.speedMps)) : s;
  }, Infinity);
  if (borrowed) {
    // Back once past the car it went round; at once, and behind that car if it must, when someone comes too soon.
    const beside = others.filter(o => o.direction === 1 && inLane(o, last)), meet = meetS(speed);
    const next = beside.filter(o => o.progressM > view.progressM - half(o) - 4).sort((a, b) => a.progressM - b.progressM)[0];
    const passS = next ? (next.progressM - view.progressM + half(next) + 6) / Math.max(3, Math.max(speed, Math.min(view.wantedMps, speed + 6)) - next.speedMps) : 0;
    const back = beside.every(o => { const gap = o.progressM - view.progressM; const closing = Math.max(0, o.speedMps - speed);
      // Not in front of one that comes up so much faster that it could not slow down in time, unless someone comes the other way.
      return gap > 0 ? gap > half(o) + 3 + Math.max(0, speed - o.speedMps) * (o.speedMps < 3 ? 2.2 : .7) : -gap > half(o) + 3 + closing + (meet > R.closingS ? closing * closing / (2 * R.brakesMps2) : 0); });
    const queue = next && next.progressM - view.progressM < 40 + speed * 1.5 && next.speedMps < Math.min(view.wantedMps, speed + 1) - 1.5;
    if (back && (!queue || meet < passS + 1)) { lane.index = last; lane.heldUntilS = view.elapsedS + R.returnHoldS; }
    return null;
  }
  // Still on its way over, and someone has come alongside in that lane since, or will have in a moment: it stays where it was.
  const near = view.lanesM.slice(0, view.own).reduce((best, at, index) => Math.abs(at - view.lateralM) < Math.abs(view.lanesM[best]! - view.lateralM) ? index : best, 0);
  if (near !== lane.index && shutM(near) === undefined && others.some(o => o.direction === 1 && Math.abs(o.laneOffsetM - view.lanesM[lane.index]!) < 1.7 && (Math.abs(o.progressM - view.progressM) < half(o) + R.besideM
    || o.progressM < view.progressM && view.progressM - o.progressM < half(o) + R.besideM + (o.speedMps - speed) * R.comesS))) {
    lane.index = near; lane.heldUntilS = view.elapsedS + R.holdS; return null;
  }
  const shut = shutM(lane.index), endM = shut === undefined ? null : view.progressM + shut - view.lengthM / 2 - 12;
  if (shut !== undefined) {
    // Its lane ends: over towards the nearest open one, a lane at a time, as soon as there is room; until then it slows for the end.
    const open = view.lanesM.map((_, index) => index).filter(index => index < view.own && shutM(index) === undefined).sort((a, b) => Math.abs(a - lane.index) - Math.abs(b - lane.index))[0];
    const next = open === undefined ? lane.index : lane.index + Math.sign(open - lane.index);
    if (next !== lane.index && room(next) && shutM(next) !== 0) { lane.index = next; lane.heldUntilS = view.elapsedS + R.holdS; return null; }
    if (open !== undefined || !spare) return endM;
  } else if (view.elapsedS >= lane.heldUntilS) {
    const now = pace(lane.index); let best = lane.index, bestPace = now;
    for (let index = 0; index < view.own; index++) {
      if (Math.abs(index - lane.index) !== 1 || !room(index) || shutM(index) !== undefined) continue;
      const there = pace(index), wantsRight = index < lane.index;
      // Moving back to the slow lane can wait for the bend to end: across the outside of one it would run wide.
      if (wantsRight && !view.straightFor(speed * 2.5, speed)) continue;
      // Hold the current line when challenged. Never swerve in front of a passer.
      if(wantsRight&&view.defend&&others.some(o=>o.direction===1&&o.progressM<view.progressM&&view.progressM-o.progressM<36&&o.speedMps>speed))continue;
      if (wantsRight ? there >= now - R.keepRightMps && there >= bestPace - R.keepRightMps : there > bestPace + R.gainMps) { best = index; bestPace = there; }
    }
    if (best !== lane.index) { lane.index = best; lane.heldUntilS = view.elapsedS + R.holdS; return null; }
  }
  if (!spare || lane.index !== last) return endM;
  const slow = ahead(last).filter(o => o.speedMps < Math.min(view.wantedMps, Math.max(speed, 12) + 1) - 2).sort((a, b) => a.progressM - b.progressM);
  if (!slow.length) return endM;
  // Everything nose to tail with the first slow car has to be passed in one go.
  let tail = slow[0]!; for (const o of ahead(last).sort((a, b) => a.progressM - b.progressM)) if (o.progressM > tail.progressM && o.progressM - tail.progressM < half(o) + tail.lengthM / 2 + R.clearM + 8) tail = o;
  const rate = Math.max(speed, Math.min(view.wantedMps, speed + 6)), relative = rate - tail.speedMps, passS = relative > 1 ? (tail.progressM - view.progressM + half(tail) + R.clearM) / relative : Infinity;
  const standing = tail.speedMps < 3, needS = standing ? Math.max(passS, 6) : passS;
  // Out early enough to be across before it reaches the car: later than that it has to slow down behind it first.
  const space = slow[0]!.progressM - view.progressM - half(slow[0]!), closing = Math.max(0, speed - slow[0]!.speedMps), start = space < 25 + closing * 5 && space > closing * 2.8;
  // `room`: nor in front of someone already passing at a higher speed.
  if (view.elapsedS >= lane.heldUntilS && start && needS < R.passMaxS && meetS(Math.max(8, rate)) > needS + R.spareS && room(view.own) && others.every(o => o.direction !== 1 || !inLane(o, view.own) || Math.abs(o.progressM - view.progressM) > half(o) + 25)
    && (standing || view.straightFor(rate * needS + 40, rate))) { lane.index = view.own; lane.heldUntilS = view.elapsedS; return null; }
  // Behind a standing car, stop with room to steer out again once the way is free: a car that has closed right up cannot.
  const waits = slow.filter(o => o.speedMps < 3).map(o => o.progressM - (o.lengthM + view.lengthM) / 2 - 12); if (endM !== null) waits.push(endM);
  return waits.length ? Math.min(...waits) : null;
}
