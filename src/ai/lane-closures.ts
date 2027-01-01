import { debris } from '../world/scene-impact';
/**
 * What every driver knows about the roadworks and crash scenes of a drive (src/world/road-scenes.ts), in one place:
 * which part of the road is shut from here to there, how fast to go past, and whose turn it is where both directions
 * share one lane. Civilians, police, rivals and the autopilot all read it; it moves nothing itself.
 *
 * Traffic reads it through RouteMetadata.laneClosures:
 * - `obstacles`: the shut part of the road as short standing strips, for anything that follows RouteFollowerObstacle.
 * - `limitMps`: the speed to pass at, from far enough back to slow down comfortably.
 * - `openLaneM` and `sharedLaneM`: the lane to use past the scene in place of a shut one.
 * - `stopM`: where to wait while the other direction comes through a shared lane.
 */
import { eastHasExtra } from '../world/lane-survey';
import type { RouteFollowerObstacle } from './physical-agents';
import type { ClosedStretch } from './rival-lanes';
import { closedRange, roadScenes, type RoadScene, type RoadScenePlan } from '../world/road-scenes';
import { sceneLayout, solidHalfM } from '../world/road-scene-layout';
import { carriagewayLayout, twoWayLaneCentres } from '../world/carriageway';
import type { WorldRoute } from '../world/route';

export type ClosureDriver = 'civilian' | 'police' | 'rival' | 'autopilot';
type RacingDriver = Exclude<ClosureDriver, 'civilian'>;
export const CLOSURE_DRIVING = {
  /** Fastest past a scene, [on a carriageway of its own, on a two-way road]. Ordinary drivers keep to the signed limit. */
  passMps: { police: [41, 29], rival: [42, 30], autopilot: [54, 34] } as Record<RacingDriver, readonly [number, number]>,
  /** Past a scene on the shoulder, with every lane open. */
  shoulderMps: { police: 50, rival: 58, autopilot: 75 } as Record<RacingDriver, number>,
  /** Braking they plan with on the way in, m/s2. */
  brakeMps2: { civilian: 1.3, police: 3.5, rival: 3, autopilot: 6 } as Record<ClosureDriver, number>,
  /** How ordinary drivers brake for the signal at a shared lane, m/s2. */
  lineBrakeMps2: 1.8,
  /** Pace out from among the cones, for a driver who ended up there. */
  leaveMps: 9,
  /** Length of one strip in the tapers and beside the full closure. */
  taperStripM: 12, stripM: 26,
  /** A driver kept in the shut lane waits this far back: enough to steer out from rest. */
  standOffM: 24,
  /** An ordinary driver starts looking for a gap in the open lane this far ahead of the cones. */
  mergeM: 650,
  /** Where one lane serves both directions the change of lane starts this far before the cones and ends this far past them. */
  leadM: 95, tailM: 12,
  /** Where the oncoming traffic waits past the end of a shared lane, and ours before it. */
  oncomingWaitM: 130, ownWaitM: 30,
  /** A racer or a police unit this close holds the oncoming traffic back (metres and seconds of driving); ordinary cars this close. */
  racerNoticeM: 250, racerNoticeS: 32, racerNoticeMaxM: 2200, civilianNoticeM: 230,
  /** Longest turn one direction gets while the other one waits. */
  turnS: 20,
  /** A car counts as in the one open lane when its body is over it: this much either side of its centre. */
  bodyM: 6,
  /** Past its own wait line by this much and still moving, a car has no stop left to reach: it is committed to the one lane and
   * will come through, so the other direction waits for it. A car standing at its line is short of this and holds nobody. */
  committedM: 2,
  /** A racer holds the other direction only this many seconds short of the lane, whatever its speed. */
  racerHoldS: 12,
} as const;

export interface ClosureRoadUser { progressM: number; speedMps: number; laneOffsetM: number; direction: 1 | -1; racing: boolean;
  /** Traffic with no body in the world: it can ask for a turn but can never occupy the one open lane. */
  bodiless?: boolean }
interface Turn { ours: boolean; sinceS: number; oursInside: boolean; theirsInside: boolean; oursBody: boolean; theirsBody: boolean; oursWait: boolean;
  /** When a racer standing at the line took the lane ahead of the queue, and the quiet that follows one pin. */
  pinSinceS?: number; pinQuietUntilS?: number }
const FREE: Turn = { ours: true, sinceS: 0, oursInside: false, theirsInside: false, oursBody: false, theirsBody: false, oursWait: false };

export class LaneClosures {
  private plan: RoadScenePlan | undefined;
  private list: readonly RoadScene[] = [];
  private readonly strips = new Map<string, readonly RouteFollowerObstacle[]>();
  private readonly turns = new Map<string, Turn>();
  private near: { from: number; to: number; list: readonly RouteFollowerObstacle[] } | null = null;
  constructor(private readonly route: WorldRoute) {}
  /** Follows the plan of the current drive; costs nothing when it has not changed. */
  follow(plan: Readonly<RoadScenePlan> | undefined): this {
    if (plan?.seed === this.plan?.seed && plan?.fromM === this.plan?.fromM) return this;
    this.plan = plan && { ...plan }; this.list = roadScenes(this.route, plan); this.strips.clear(); this.turns.clear(); this.near = null;
    return this;
  }
  get scenes(): readonly RoadScene[] { return this.list; }
  /** The scene with a lane shut that a driver at this chainage is in or coming up to. */
  private ahead(progressM: number, aheadM: number, pastM = 0): RoadScene | undefined {
    return this.list.find(s => s.lanesClosed > 0 && progressM > s.taperFromM - aheadM && progressM < s.endM + pastM);
  }
  /** Whether a vehicle of this size here would stand in the shut part of the road, or (two-way roads) in its queue. */
  occupies(progressM: number, lateralM: number, widthM = 2, lengthM = 5): boolean {
    const s = this.list.find(scene => progressM > scene.taperFromM - lengthM && progressM < scene.endM + lengthM);
    return !!s && [-lengthM / 2, 0, lengthM / 2].some(d => { const r = closedRange(s, progressM + d); return !!r && lateralM + widthM / 2 + .2 > r[0] && lateralM - widthM / 2 - .2 < r[1]; });
  }
  /**
   * For a driver who stands among the cones already (pushed in, or autodrive switched on there): the lane to leave for, and
   * whether it is free. `aheadM`: also one who has stopped that far before them, with traffic beside it. The cones do not hold a car and must not stop this one, but it waits for whoever is coming.
   */
  leave(at: { progressM: number; laneOffsetM: number; widthM: number; lengthM: number; speedMps: number; id: string }, others: readonly RouteFollowerObstacle[], aheadM = 0): { laneM: number; free: boolean } | undefined {
    if (at.speedMps > CLOSURE_DRIVING.leaveMps + 2 || !this.among(at, aheadM)) return undefined;
    // Astride the line counts as well: half a car among the cones is held by them just the same.
    const s = this.ahead(at.progressM, at.lengthM + aheadM, at.lengthM), astride = !!s && (at.laneOffsetM - s.openLaneM) * (s.side === 'right' ? 1 : -1) > .8 && Math.abs(at.laneOffsetM - s.openLaneM) < Math.abs(s.outerM - s.openLaneM);
    const laneM = astride ? s!.openLaneM : this.openLaneM(at.progressM, at.laneOffsetM, at.lengthM + aheadM); if (laneM === at.laneOffsetM) return undefined;
    return { laneM, free: others.every(o => {
      if (o.id === at.id || o.standOffM !== undefined || Math.abs(o.laneOffsetM - laneM) > (o.widthM + at.widthM) / 2 + .3) return true;
      const gap = o.progressM - at.progressM, lengths = (o.lengthM + at.lengthM) / 2; if (o.direction < 0) return gap < -lengths || gap > lengths + 20 + o.speedMps * 5;
      // Whoever stands right behind has stopped to let this one out.
      return gap > lengths + 3 || -gap > lengths + (o.speedMps < 1 ? .5 : 3 + o.speedMps * 1.6);
    }) };
  }
  /** Where the road is down to its open lane, or just before that: everybody there is in one line. */
  private narrows(progressM: number): boolean { return this.list.some(s => s.lanesClosed > 0 && progressM > s.taperFromM - 130 && progressM < s.endM); }
  /**
   * For a racer or a siren: the pace at which it can still fall in behind a slower car that it would only reach where the
   * lanes have narrowed and there is no way round.
   */
  queueMps(progressM: number, speedMps: number, id: string, others: readonly (Pick<RouteFollowerObstacle, 'id' | 'progressM' | 'speedMps' | 'direction' | 'standOffM'> & { laneOffsetM?: number })[], driver: RacingDriver): number {
    let most = Infinity; if (!this.covers(progressM, 600)) return most;
    for (const o of others) {
      const gap = o.progressM - progressM; if (o.id === id || o.direction < 0 || o.standOffM !== undefined || gap <= 0 || gap > 600) continue;
      if (o.speedMps < 1 && this.leavesRoom(o)) continue;
      if (!this.narrows(o.progressM) && !(speedMps > o.speedMps && this.narrows(o.progressM + Math.max(0, o.speedMps) * gap / (speedMps - o.speedMps)))) continue;
      most = Math.min(most, Math.sqrt(o.speedMps ** 2 + 2 * CLOSURE_DRIVING.brakeMps2[driver] * Math.max(0, gap - 14)));
    }
    return most;
  }
  /** Stands beside the open lane and will not join it: the player who has stopped to look, or anyone past the line where traffic waits its turn. */
  private leavesRoom(o: { id: string; progressM: number; laneOffsetM?: number }): boolean {
    const s = this.ahead(o.progressM, 130); return !!s && o.laneOffsetM !== undefined && Math.abs(o.laneOffsetM - s.openLaneM) > 2.8 && (o.id === 'player' || o.progressM > s.taperFromM - CLOSURE_DRIVING.ownWaitM + 5);
  }
  /** In one of the strips that hold everybody else back: such a driver would never move again without `leave`. */
  private among(at: { progressM: number; laneOffsetM: number; widthM: number; lengthM: number }, aheadM: number): boolean {
    return this.list.some(s => at.progressM > s.taperFromM - at.lengthM - aheadM && at.progressM < s.endM + at.lengthM
      && this.stripsOf(s).some(o => o.progressM - at.progressM < (o.lengthM + at.lengthM) / 2 + aheadM && at.progressM - o.progressM < (o.lengthM + at.lengthM) / 2 && Math.abs(o.laneOffsetM - at.laneOffsetM) < (o.widthM + at.widthM) / 2 + .6));
  }
  /** Somewhere in or at the ends of a scene: no car starts here. */
  covers(progressM: number, marginM = 150): boolean { return this.list.some(s => progressM > s.taperFromM - marginM && progressM < s.endM + marginM); }

  /** The shut parts of the road within reach, as standing strips across it. */
  obstacles(progressM: number, reachM = 3400): readonly RouteFollowerObstacle[] {
    const loose=debris.get(this.route);
    if(loose?.size)return [...this.stripsNear(progressM,reachM),...loose.values()];
    return this.stripsNear(progressM,reachM);
  }
  private stripsNear(progressM:number,reachM:number):readonly RouteFollowerObstacle[]{
    const n = this.near; if (n && progressM - reachM >= n.from && progressM + reachM <= n.to) return n.list;
    const from = progressM - reachM - 300, to = progressM + reachM + 300;
    this.near = { from, to, list: this.list.filter(s => s.endM > from && s.taperFromM < to).flatMap(s => this.stripsOf(s)) };
    return this.near.list;
  }
  /** The same strips, as racers choosing a lane take them (src/ai/rival-lanes.ts): what is shut in the next half kilometre. */
  shut(progressM: number, onlyLaneM?: number): readonly ClosedStretch[] {
    const s = this.ahead(progressM, 600, 40); if (!s || onlyLaneM !== undefined && s.shared && this.committed(s, onlyLaneM)) return [];
    return this.stripsOf(s).map(o => ({ fromM: o.progressM - o.lengthM / 2, toM: o.progressM + o.lengthM / 2, leftM: o.laneOffsetM - o.widthM / 2, rightM: o.laneOffsetM + o.widthM / 2 }));
  }
  private stripsOf(scene: RoadScene): readonly RouteFollowerObstacle[] {
    const known = this.strips.get(scene.id); if (known) return known;
    const D = CLOSURE_DRIVING, out: RouteFollowerObstacle[] = [];
    const cut = (fromM: number, toM: number, stripM: number) => {
      const count = Math.ceil((toM - fromM) / stripM), length = (toM - fromM) / count;
      for (let i = 0; i < count; i++) {
        const from = fromM + i * length, ranges = [from + .01, from + length - .01].map(s => closedRange(scene, s)!);
        const low = Math.min(...ranges.map(r => r[0])), high = Math.max(...ranges.map(r => r[1]));
        out.push({ id: `${scene.id}-${out.length}`, progressM: from + length / 2, laneOffsetM: (low + high) / 2, direction: 1, speedMps: 0, lengthM: length, widthM: high - low, standOffM: D.standOffM });
      }
    };
    cut(scene.taperFromM, scene.closedFromM, D.taperStripM); cut(scene.closedFromM, scene.closedToM, D.stripM); cut(scene.closedToM, scene.endM, D.taperStripM);
    // Heavy things beside the open lanes, such as a message board on the shoulder: nobody passes there either.
    for (const item of sceneLayout(this.route, scene).items) {
      const half = solidHalfM(item.model), shut = closedRange(scene, item.s); if (!half || shut && item.lateralM > shut[0] - .3 && item.lateralM < shut[1] + .3) continue;
      const cos = Math.abs(Math.cos(item.turnRad)), sin = Math.abs(Math.sin(item.turnRad)); out.push({ id: `${scene.id}-${out.length}`, progressM: item.s, laneOffsetM: item.lateralM, direction: 1, speedMps: 0, lengthM: 2 * (half[2] * cos + half[0] * sin), widthM: 2 * (half[0] * cos + half[2] * sin), standOffM: D.standOffM });
    }
    out.sort((a, b) => a.progressM - b.progressM); this.strips.set(scene.id, out); return out;
  }

  /** Speed to stay under at a chainage: the pace past the scene, and the braking curve on the way to it. */
  limitMps(progressM: number, direction: 1 | -1, driver: ClosureDriver): number {
    const D = CLOSURE_DRIVING, reach = 1400; let limit = Infinity;
    for (const s of this.list) {
      if (s.taperFromM > progressM + reach) break;
      if (s.endM < progressM - reach) continue;
      const two = this.route.twoWayAt(s.closedFromM);
      if (direction < 0 && !two) continue; // Behind a median the other direction drives on.
      const pass = driver === 'civilian' ? (s.postedKmh + (s.lanesClosed ? 0 : 20)) / 3.6 : s.lanesClosed ? D.passMps[driver][two ? 1 : 0] : D.shoulderMps[driver];
      const before = direction > 0 ? s.taperFromM - (s.shared ? D.leadM : 40) - progressM : progressM - s.endM - (s.shared ? D.oncomingWaitM : 40), past = direction > 0 ? progressM - s.endM : s.taperFromM - progressM;
      if (past < 0) limit = Math.min(limit, Math.sqrt(pass * pass + 2 * D.brakeMps2[driver] * Math.max(0, before)));
    }
    return limit;
  }

  /**
   * The one lane both directions use here, for drivers of our direction: they steer for it before the cones and leave it
   * after them. Given where the driver is, it answers undefined while they have to wait in their own lane.
   */
  sharedLaneM(progressM: number, lateralM?: number, racing = false): number | undefined {
    const s = this.ahead(progressM, CLOSURE_DRIVING.leadM, CLOSURE_DRIVING.tailM); if (!s?.shared) return undefined;
    return lateralM !== undefined && progressM < s.taperFromM - 14 && !this.goesOn(s, lateralM) && this.waits(s, 1, racing) ? undefined : s.openLaneM;
  }
  private committed(s: RoadScene, lateralM: number): boolean { return Math.abs(lateralM - s.openLaneM) < 2; }
  /** Moving through the open lane already, so past waiting; but not one who was passing somebody in the oncoming lane while a car still comes through. */
  private goesOn(s: RoadScene, lateralM: number): boolean { return this.committed(s, lateralM) && !this.turns.get(s.id)?.theirsInside; }
  private waits(s: RoadScene, direction: 1 | -1, _racing: boolean): boolean {
    // The light is the authority for everybody, racers included: a racer's priority is over who is given the lane next, which is
    // the notice updateTurns gives it, not over the light once the other direction has it. A racer that reads only bodies inside
    // creeps past its own line on the other side's green, and from there it is committed and the two directions meet in the lane.
    const go = this.signals(s); return direction > 0 ? !go.ours : !go.theirs;
  }
  /** The lane centre to drive in from `aheadM` before the cones: the wanted one, or the open one where that is shut. */
  openLaneM(progressM: number, wantedM: number, aheadM: number = CLOSURE_DRIVING.mergeM): number {
    const s = this.ahead(progressM, aheadM); if (!s) {
      // Beside a car on the shoulder every lane is open, but the racing line may run too close to it.
      const beside = this.list.find(scene => !scene.lanesClosed && progressM > scene.taperFromM - Math.min(aheadM, 260) && progressM < scene.endM);
      return !beside || (beside.side === 'right' ? wantedM < beside.lineM - 1.3 : wantedM > beside.lineM + 1.3) ? wantedM : beside.openLaneM;
    }
    if (progressM > s.taperFromM - 130) return s.shared && progressM < s.taperFromM - CLOSURE_DRIVING.leadM || (s.side === 'right' ? wantedM < s.lineM : wantedM > s.lineM) ? wantedM : s.openLaneM;
    // Further back the road may still have another width: count lanes from the side that closes.
    const width = this.route.sample(progressM).width, lanes = this.route.twoWayAt(progressM) ? twoWayLaneCentres(width, eastHasExtra(this.route, progressM)).ours : carriagewayLayout(width).laneCentresM;
    const nearest = lanes.reduce((best, m, i) => Math.abs(m - wantedM) < Math.abs(lanes[best]! - wantedM) ? i : best, 0), last = lanes.length - 1;
    const open = s.side === 'right' ? Math.max(nearest, Math.min(last, s.lanesClosed)) : Math.min(nearest, Math.max(0, last - s.lanesClosed));
    return open === nearest || s.shared ? wantedM : lanes[open]!;
  }

  /**
   * Whose turn it is at the shared lanes. A racer or police unit coming up stops the oncoming traffic well before it
   * arrives, so it never meets anyone in the one open lane; ordinary traffic of both directions takes turns.
   */
  updateTurns(users: readonly ClosureRoadUser[], progressM: number, elapsedS: number): void {
    const D = CLOSURE_DRIVING;
    for (const s of this.list) {
      if (!s.shared) continue;
      if (Math.abs(s.closedFromM - progressM) > 6000) { this.turns.delete(s.id); continue; }
      let turn = this.turns.get(s.id); if (!turn) this.turns.set(s.id, turn = { ...FREE, sinceS: elapsedS });
      let racer = false, oursNear = false, theirsNear = false, oursWaitingRacer = false;
      turn.oursInside = false; turn.theirsInside = false; turn.oursBody = false; turn.theirsBody = false; turn.oursWait = false;
      // Inside is the one open lane itself: a body over the stretch from the cones to their end. A car waiting at its line is
      // not inside, however close it stands, and a queue back along its own road is only waiting.
      for (const u of users) {
        // A car with no body cannot hold the lane: it counts as demand only. Letting it set inside/body would keep the lane
        // "occupied" for as long as the traffic stream lasts, and the turn can only change hands when the lane is empty, so
        // our side would never get the green back. Its promoted body reports real occupancy a frame later.
        if (u.bodiless) {
          if (u.direction < 0) { const back = u.progressM - s.endM - D.oncomingWaitM; if (back >= -D.oncomingWaitM && back < D.civilianNoticeM) theirsNear = true; }
          else { const back = s.taperFromM - D.ownWaitM - u.progressM; if (back >= -D.ownWaitM && back < D.civilianNoticeM) oursNear = true; }
          continue;
        }
        // In or committed. Inside is the stretch itself: a body over the road from the cones to their end. Committed is the approach
        // back to that direction's own wait line while the car is still moving: past its line a car has no stop left to reach, so
        // it will come through and it will clear, and the other direction must not be waved in the second before it arrives. A car
        // standing at its line is neither, so a queue at the line never holds the lane, which is what this window must not do.
        const body = u.progressM > s.taperFromM - D.bodyM && u.progressM < s.endM + D.bodyM;
        const past = u.direction > 0 ? u.progressM > s.taperFromM - D.ownWaitM + D.committedM && u.progressM < s.endM + D.bodyM : u.progressM < s.endM + D.oncomingWaitM - D.committedM && u.progressM > s.taperFromM - D.bodyM;
        const inside = body || past && u.speedMps > 1;
        if (u.direction < 0) {
          if (inside) { turn.theirsInside = true; turn.theirsBody ||= body; }
          else { const back = u.progressM - s.endM - D.oncomingWaitM; if (back >= -D.oncomingWaitM && back < D.civilianNoticeM) theirsNear = true; }
        } else {
          if (inside) { turn.oursInside = true; turn.oursBody ||= body; }
          else { const back = s.taperFromM - D.ownWaitM - u.progressM; if (back >= -D.ownWaitM && back < D.civilianNoticeM) oursNear = true; }
          // A racer that is coming gets the lane; one that has stopped does not hold it, but still counts as waiting above.
          // A racer holds the lane from 250 m out, or from as far as it covers in racerHoldS at its own speed: a fast one needs
          // the longer notice to have the lane clear when it arrives, a slow one does not hold it for a minute.
          if (u.racing) racer ||= u.speedMps > 2 && u.progressM < s.endM + 40 && (s.taperFromM - D.ownWaitM - u.progressM < 60 || s.taperFromM - D.ownWaitM - u.progressM < Math.max(D.racerNoticeM, u.speedMps * D.racerHoldS));
          // A racer standing at its line waiting for the light still gets the lane next: with a steady oncoming stream the lane is never
          // empty for a whole turn, so a waiting racer that gives up its priority would wait for good.
          if (u.racing && u.speedMps <= 2) { const w = s.taperFromM - D.ownWaitM - u.progressM; oursWaitingRacer ||= u.progressM < s.endM + 40 && w > -D.ownWaitM && w < 60; }
        }
      }
      const longS = elapsedS - turn.sinceS, wasOurs = turn.ours, empty = !turn.oursInside && !turn.theirsInside;
      turn.oursWait = oursWaitingRacer;
      // A racer standing at its line gets the lane next, but not for good: a parked racer would otherwise hold the light for as long
      // as it stands there and the queue at the closure would never be served. The pin lasts one turn; after it the turn goes round
      // as usual, and a new pin waits a turn of its own, so a racer that keeps waiting still gets the lane next without starving the
      // queue. A racer that is still coming keeps the lane outright: it will pass, so it cannot hold anything for long.
      if (oursWaitingRacer) { if (turn.pinSinceS === undefined && (turn.pinQuietUntilS ?? -Infinity) <= elapsedS) turn.pinSinceS = elapsedS; }
      else turn.pinSinceS = undefined;
      // The pin runs down only while the stretch is clear for the racer to take: a body still clearing it must not use the turn up.
      if (turn.pinSinceS !== undefined && turn.theirsInside) turn.pinSinceS = elapsedS;
      const pinned = turn.pinSinceS !== undefined && elapsedS - turn.pinSinceS < D.turnS;
      if (turn.pinSinceS !== undefined && !pinned) { turn.pinQuietUntilS = elapsedS + D.turnS; turn.pinSinceS = undefined; }
      if (racer || pinned) turn.ours = true;
      else if (empty) {
        // The lane is free: hand it to the side that is waiting, and to the other side once this one has had its turn.
        const mine = turn.ours ? oursNear : theirsNear, other = turn.ours ? theirsNear : oursNear;
        if (other && (!mine || longS > D.turnS)) turn.ours = !turn.ours;
      }
      if (turn.ours !== wasOurs) turn.sinceS = elapsedS;
    }
  }
  /** What the signal shows our direction, and the oncoming one, at a shared lane. */
  signals(scene: RoadScene): { ours: boolean; theirs: boolean } {
    const t = this.turns.get(scene.id) ?? FREE;
    // The one open lane: a body over the stretch outranks a car that is only on its way in, so a direction is never sent into a
    // lane the other side is already in. Two bodies is a real standoff and the turn decides it; otherwise the turn holder has the
    // lane when it is empty. Nobody is ever left without a light, which used to stop both directions for good.
    if (t.oursBody && t.theirsBody) return { ours: t.ours, theirs: !t.ours };
    if (t.oursBody) return { ours: true, theirs: false };
    // Our racer is standing at its line waiting for the lane: nobody else is let in behind the cars still clearing it.
    if (t.theirsBody) return { ours: false, theirs: !t.oursWait };
    if (t.oursInside && t.theirsInside) return { ours: t.ours, theirs: !t.ours };
    return { ours: t.oursInside || !t.theirsInside && t.ours, theirs: t.theirsInside || !t.oursInside && !t.ours };
  }
  /**
   * Where to stop for the other direction now, or undefined. A racer only waits for cars that are already inside. `bodyM`: where
   * the car itself is across the road; sent back half-way across, it gets some more metres to be in its own lane when it stops.
   */
  stopM(progressM: number, direction: 1 | -1, speedMps: number, lateralM: number, racing = false, bodyM?: number): number | undefined {
    const D = CLOSURE_DRIVING;
    for (const s of this.list) {
      if (!s.shared || Math.abs(s.closedFromM - progressM) > 900) continue;
      const back = direction > 0 && bodyM !== undefined && Math.abs(bodyM - s.openLaneM) < 3 ? 12 : 0, at = direction > 0 ? s.taperFromM - D.ownWaitM + back : s.endM + D.oncomingWaitM, room = (at - progressM) * direction;
      // Well past its line a car drives on. Rolled a little over it, it waits there while the light is red for it and goes when
      // it is green, so it can never be held for good with its own direction waiting behind it. Short of the line and too close
      // to stop, it drives on too.
      const canStop = room > speedMps * speedMps / (2 * (racing ? 18 : 12)) + 1;
      if (room < (direction > 0 ? -3.5 : -7)) continue;
      if (room < 0) { if (this.waits(s, direction, racing)) return at; continue; }
      if (!canStop && room < D.bodyM) continue;
      if (direction > 0 && room < D.leadM && this.goesOn(s, lateralM)) continue;
      // Only the one open lane goes through: a car that is not in it stops at the line whatever the light, so nobody drives
      // into the cones or into the lane from the wrong side (a racer still passing somebody in the oncoming lane).
      if (direction > 0 && room < D.leadM && !this.committed(s, lateralM)) return at;
      if (this.waits(s, direction, racing)) return at;
    }
    return undefined;
  }
}
