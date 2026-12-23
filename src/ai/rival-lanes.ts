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
export interface RacingLaneView {
  id: string; progressM: number; lateralM: number; speedMps: number;
  /** Speed it would hold here with an empty road. */
  wantedMps: number;
  lengthM: number; widthM: number; elapsedS: number; closingMps2: number;
  /** Lane centres, positive right: this direction's `own` lanes from the slow one, then the oncoming lane beside them if it may be used. */
  lanesM: readonly number[]; own: number;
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
  const ahead = (index: number) => others.filter(o => o.direction === 1 && inLane(o, index) && o.progressM > view.progressM && o.progressM - view.progressM < R.nearM + speed * R.roadS + Math.max(0, view.wantedMps - o.speedMps) * R.closingS);
  /** How fast the lane lets it go: the slowest car in reach, a little more for one still far off. */
  const pace = (index: number) => ahead(index).reduce((v, o) => Math.min(v, o.speedMps + Math.max(0, o.progressM - view.progressM - half(o) - 10) * .08), view.wantedMps);
  /** Room to move across: nobody beside, nobody closing from behind, and no car just ahead that it would run into while moving. */
  const room = (index: number) => others.every(o => {
    if (o.direction !== 1 || !inLane(o, index)) return true;
    const gap = o.progressM - view.progressM, closing = speed - o.speedMps;
    return gap > 0 ? gap > half(o) + 4 + Math.max(0, closing) * 1.3 : -gap > half(o) + 5 + Math.max(0, -closing) * 3.2;
  });
  lane.alone = !lane.strayed && lane.index < view.own && others.every(o => {
    const gap = o.progressM - view.progressM, closing = Math.max(0, gap > 0 ? view.wantedMps - o.speedMps * o.direction : o.speedMps - speed);
    return o.direction === -1 && view.lanesM.length > view.own || gap > R.nearM * 2 + speed * R.roadS + closing * R.closingS || gap < -R.nearM * 1.5 - closing * 5;
  });
  const aside = Math.abs(view.lateralM - lane.offsetM), outside = view.lateralM > view.lanesM[0]! + 1.7 || view.lateralM < view.lanesM[view.lanesM.length - 1]! - 1.7;
  if (lane.strayed || (lane.line ?? 0) < .05 && (outside && aside > 1.6 || aside > 2.6)) {
    // Nearest lane of its own side; in it already, it simply drives on.
    lane.index = view.lanesM.slice(0, view.own).reduce((best, centre, index) => Math.abs(centre - view.lateralM) < Math.abs(view.lanesM[best]! - view.lateralM) ? index : best, 0);
    lane.strayed = Math.abs(view.lateralM - view.lanesM[lane.index]!) > 1.2 && !room(lane.index); lane.offsetM = view.lateralM; lane.heldUntilS = view.elapsedS + R.holdS; return null;
  }
  const last = view.own - 1, borrowed = lane.index > last, spare = view.lanesM.length > view.own;
  /** Seconds until it would meet the nearest car coming the other way in the oncoming lane. */
  const meetS = (withinSpeed: number) => others.reduce((s, o) => {
    const gap = o.progressM - view.progressM; return o.direction === -1 && inLane(o, view.own) && gap > -half(o) - 4 ? Math.min(s, Math.max(0, gap - half(o)) / Math.max(1, withinSpeed + o.speedMps)) : s;
  }, Infinity);
  if (borrowed) {
    // Back once past the car it went round; at once, and behind that car if it must, when someone comes too soon.
    const beside = others.filter(o => o.direction === 1 && inLane(o, last)), meet = meetS(speed);
    const next = beside.filter(o => o.progressM > view.progressM - half(o) - 4).sort((a, b) => a.progressM - b.progressM)[0];
    const passS = next ? (next.progressM - view.progressM + half(next) + 6) / Math.max(3, Math.max(speed, Math.min(view.wantedMps, speed + 6)) - next.speedMps) : 0;
    const back = beside.every(o => { const gap = o.progressM - view.progressM; return gap > 0 ? gap > half(o) + 3 + Math.max(0, speed - o.speedMps) * (o.speedMps < 3 ? 2.2 : .7) : -gap > half(o) + 3 + Math.max(0, o.speedMps - speed); });
    const queue = next && next.progressM - view.progressM < 40 + speed * 1.5 && next.speedMps < Math.min(view.wantedMps, speed + 1) - 1.5;
    if (back && (!queue || meet < passS + 1)) { lane.index = last; lane.heldUntilS = view.elapsedS + R.returnHoldS; }
    return null;
  }
  if (view.elapsedS >= lane.heldUntilS) {
    const now = pace(lane.index); let best = lane.index, bestPace = now;
    for (let index = 0; index < view.own; index++) {
      if (Math.abs(index - lane.index) !== 1 || !room(index)) continue;
      const there = pace(index), wantsRight = index < lane.index;
      // Moving back to the slow lane can wait for the bend to end: across the outside of one it would run wide.
      if (wantsRight && !view.straightFor(speed * 2.5, speed)) continue;
      if (wantsRight ? there >= now - R.keepRightMps && there >= bestPace - R.keepRightMps : there > bestPace + R.gainMps) { best = index; bestPace = there; }
    }
    if (best !== lane.index) { lane.index = best; lane.heldUntilS = view.elapsedS + R.holdS; return null; }
  }
  if (!spare || lane.index !== last) return null;
  const slow = ahead(last).filter(o => o.speedMps < Math.min(view.wantedMps, Math.max(speed, 12) + 1) - 2).sort((a, b) => a.progressM - b.progressM);
  if (!slow.length) return null;
  // Everything nose to tail with the first slow car has to be passed in one go.
  let tail = slow[0]!; for (const o of ahead(last)) if (o.progressM > tail.progressM && o.progressM - tail.progressM < half(o) + tail.lengthM / 2 + R.clearM + 8) tail = o;
  const rate = Math.max(speed, Math.min(view.wantedMps, speed + 6)), relative = rate - tail.speedMps, passS = relative > 1 ? (tail.progressM - view.progressM + half(tail) + R.clearM) / relative : Infinity;
  const standing = tail.speedMps < 3, needS = standing ? Math.max(passS, 6) : passS;
  // Out early enough to be across before it reaches the car: later than that it has to slow down behind it first.
  const space = slow[0]!.progressM - view.progressM - half(slow[0]!), closing = Math.max(0, speed - slow[0]!.speedMps), start = space < 25 + closing * 5 && space > closing * 2.8;
  if (view.elapsedS >= lane.heldUntilS && start && needS < R.passMaxS && meetS(Math.max(8, rate)) > needS + R.spareS && others.every(o => o.direction !== 1 || !inLane(o, view.own) || Math.abs(o.progressM - view.progressM) > half(o) + 25)
    && (standing || view.straightFor(rate * needS + 40, rate))) { lane.index = view.own; lane.heldUntilS = view.elapsedS; return null; }
  // Behind a standing car, stop with room to steer out again once the way is free: a car that has closed right up cannot.
  const stopped = slow.filter(o => o.speedMps < 3); return stopped.length ? Math.min(...stopped.map(o => o.progressM - o.lengthM / 2)) - view.lengthM / 2 - 12 : null;
}
