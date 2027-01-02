// Which lane a rival races in: passing, oncoming traffic, standing cars and lane changes at the same moment. G09, D39.
import { describe, expect, it } from 'vitest';
import { chooseRacingLane, type ClosedStretch, type RacingLaneState, type RacingLaneView } from '../src/ai/rival-lanes';
import type { RouteFollowerObstacle } from '../src/ai/physical-agents';

const TWO_LANES = [2.3, -2.3], TWO_WAY = [1.9, -1.9];
const lane = (index = 0, offsetM = TWO_LANES[index]!): RacingLaneState => ({ index, offsetM, heldUntilS: 0, decidedAtS: 0 });
const view = (over: Partial<RacingLaneView> = {}): RacingLaneView => ({ id: 'me', progressM: 1000, lateralM: 2.3, speedMps: 60, wantedMps: 70, lengthM: 4.6, widthM: 2, elapsedS: 10, closingMps2: 5, lanesM: TWO_LANES, own: 2, straightFor: () => true, ...over });
const car = (id: string, aheadM: number, laneOffsetM: number, speedMps: number, direction: 1 | -1 = 1): RouteFollowerObstacle => ({ id, progressM: 1000 + aheadM, laneOffsetM, direction, speedMps, lengthM: 4.6, widthM: 1.9 });
const shut = (fromM: number, toM: number, leftM: number, rightM: number): ClosedStretch => ({ fromM, toM, leftM, rightM });
const twoWay = (over: Partial<RacingLaneView> = {}) => view({ lanesM: TWO_WAY, own: 1, lateralM: 1.9, ...over });

describe('racing lanes', () => {
  it('goes round a slower car in the free lane, but not into a car beside or one closing fast from behind', () => {
    const slow = car('slow', 90, 2.3, 28);
    const free = lane(); chooseRacingLane(free, view(), [slow]); expect(free.index).toBe(1);
    const beside = lane(); chooseRacingLane(beside, view(), [slow, car('beside', -2, -2.3, 60)]); expect(beside.index).toBe(0);
    const behind = lane(); chooseRacingLane(behind, view(), [slow, car('fast', -40, -2.3, 80)]); expect(behind.index).toBe(0);
  });
  it('gives up a lane change while it is still in its own lane when someone comes alongside in the other, or is about to', () => {
    const moving = () => lane(1, 1.2), at = view({ lateralM: 1.2, speedMps: 26, wantedMps: 50 }), slow = car('slow', 60, 2.3, 20);
    const free = moving(); chooseRacingLane(free, at, [slow]); expect(free.index).toBe(1);
    const beside = moving(); chooseRacingLane(beside, at, [slow, car('beside', 3, -2.3, 26)]); expect(beside.index).toBe(0);
    const comes = moving(); chooseRacingLane(comes, at, [slow, car('fast', -25, -2.3, 44)]); expect(comes.index).toBe(0);
    // Across already: it goes on.
    const over = lane(1, -1.2); chooseRacingLane(over, view({ lateralM: -1.2, speedMps: 26, wantedMps: 50 }), [slow, car('fast', -25, -2.3, 44)]); expect(over.index).toBe(1);
  });
  it('does not take a lane another racer is already moving to', () => {
    const slow = car('slow', 90, 2.3, 28), moving = { ...car('other', 8, -5.5, 58), movingToM: -2.3 };
    const own = lane(); chooseRacingLane(own, view(), [slow, moving]); expect(own.index).toBe(0);
  });
  it('comes back to the slow lane only on a straight enough road', () => {
    const straight = lane(1); chooseRacingLane(straight, view({ lateralM: -2.3 }), []); expect(straight.index).toBe(0);
    const bend = lane(1); chooseRacingLane(bend, view({ lateralM: -2.3, straightFor: () => false }), []); expect(bend.index).toBe(1);
  });
  it('borrows the oncoming lane only with time to be back before anyone comes', () => {
    const slow = car('slow', 90, 1.9, 35), start = () => lane(0, 1.9);
    const clear = start(); chooseRacingLane(clear, twoWay(), [slow]); expect(clear.index).toBe(1);
    const oncoming = start(); chooseRacingLane(oncoming, twoWay(), [slow, car('truck', 420, -1.9, 28, -1)]); expect(oncoming.index).toBe(0);
    const blind = start(); chooseRacingLane(blind, twoWay({ straightFor: () => false }), [slow]); expect(blind.index).toBe(0);
    // Too close and too fast to be across in time: it slows down behind the car first.
    const late = start(); chooseRacingLane(late, twoWay({ speedMps: 80, wantedMps: 85 }), [car('slow', 60, 1.9, 28)]); expect(late.index).toBe(0);
  });
  it('checks the full nose-to-tail queue regardless of obstacle order before borrowing an oncoming lane', () => {
    const first = car('first', 90, 1.9, 35), middle = car('middle', 116, 1.9, 35), last = car('last', 142, 1.9, 35);
    const truck = car('truck', 650, -1.9, 28, -1);
    for (const queue of [[first, middle, last], [last, middle, first], [middle, first, last]]) {
      const own = lane(0, 1.9);
      chooseRacingLane(own, twoWay(), [...queue, truck]);
      expect(own.index).toBe(0);
    }
    const clear = lane(0, 1.9);
    chooseRacingLane(clear, twoWay(), [last, middle, first]);
    expect(clear.index).toBe(1);
  });
  it('does not pull out in front of a faster racer that is already passing', () => {
    const slow = car('slow', 40, 1.9, 18), at = { speedMps: 22, wantedMps: 60 }, clear = lane(0, 1.9); chooseRacingLane(clear, twoWay(at), [slow]); expect(clear.index).toBe(1);
    const passed = lane(0, 1.9); chooseRacingLane(passed, twoWay(at), [slow, car('fast', -45, -1.9, 50)]); expect(passed.index).toBe(0);
  });
  it('pulls back in behind the car it was passing when someone comes the other way', () => {
    const out = lane(1, -1.9); chooseRacingLane(out, twoWay({ lateralM: -1.9 }), [car('slow', 40, 1.9, 50), car('truck', 300, -1.9, 28, -1)]); expect(out.index).toBe(0);
  });
  it('does not come back right in front of a racer closing at race speed, unless someone comes the other way', () => {
    // Ren Mercer, slow in the oncoming lane beside a standing car, moved over 100 m ahead of a rival at 265 km/h (km 250.7, 2 January 2027).
    const at = twoWay({ lateralM: -1.9, speedMps: 7 }), fast = car('fast', -101, 1.9, 73);
    const out = lane(1, -1.9); chooseRacingLane(out, at, [fast]); expect(out.index).toBe(1);
    const far = lane(1, -1.9); chooseRacingLane(far, at, [car('fast', -560, 1.9, 73)]); expect(far.index).toBe(0);
    const met = lane(1, -1.9); chooseRacingLane(met, at, [fast, car('truck', 90, -1.9, 25, -1)]); expect(met.index).toBe(0);
  });
  it('waits behind a standing car with room to steer out again', () => {
    const own = lane(0, 1.9), wait = chooseRacingLane(own, twoWay({ speedMps: 20 }), [car('stopped', 60, 1.9, 0), car('truck', 150, -1.9, 28, -1)]);
    expect(own.index).toBe(0); expect(wait).not.toBeNull(); expect(wait!).toBeLessThan(1060 - 10); expect(wait!).toBeGreaterThan(1030);
  });
  it('a car knocked out of its lane keeps where it is until there is room, then rejoins', () => {
    const off = lane(0); chooseRacingLane(off, view({ lateralM: 6.5 }), [car('beside', 1, 2.3, 60)]); expect(off.strayed).toBe(true); expect(off.offsetM).toBeCloseTo(6.5, 6);
    chooseRacingLane(off, view({ lateralM: 6.5, elapsedS: 12 }), []); expect(off.strayed).toBe(false);
  });
  it('uses the racing line only with nobody near', () => {
    const own = lane(); chooseRacingLane(own, view(), []); expect(own.alone).toBe(true);
    chooseRacingLane(own, view(), [car('slow', 200, -2.3, 28)]); expect(own.alone).toBe(false);
    chooseRacingLane(own, view(), [car('chaser', -50, 2.3, 65)]); expect(own.alone).toBe(false);
  });
  it('leaves a lane that is shut ahead as soon as there is room, and never moves into one', () => {
    const works = [shut(1300, 1800, .5, 4.5)];
    const own = lane(); expect(chooseRacingLane(own, view({ closed: works }), [])).toBeNull(); expect(own.index).toBe(1);
    // In the open lane it stays there, however empty the shut one is, and keeps off the racing line.
    own.heldUntilS = 0; chooseRacingLane(own, view({ lateralM: -2.3, closed: works }), [car('slow', 90, -2.3, 40)]); expect(own.index).toBe(1); expect(own.alone).toBe(false);
    // Past the end it is a road like any other again.
    chooseRacingLane(own, view({ lateralM: -2.3, progressM: 1810, closed: works, elapsedS: 20 }), []); expect(own.index).toBe(0);
  });
  it('waits before the cones with room to steer out while the open lane is taken', () => {
    const own = lane(), wait = chooseRacingLane(own, view({ closed: [shut(1300, 1800, .5, 4.5)] }), [car('beside', 0, -2.3, 60)]);
    expect(own.index).toBe(0); expect(wait).toBeCloseTo(1300 - 2.3 - 12, 6);
  });
  it('crosses two shut lanes one at a time to the open one', () => {
    const three = { lanesM: [4, 0, -4], own: 3, closed: [shut(1300, 1800, -1.8, 6)] }, own = lane(0, 4);
    chooseRacingLane(own, view({ ...three, lateralM: 4 }), []); expect(own.index).toBe(1);
    chooseRacingLane(own, view({ ...three, lateralM: 0, elapsedS: 12 }), []); expect(own.index).toBe(2);
  });
  it('does not borrow an oncoming lane that is shut', () => {
    const own = lane(0, 1.9); chooseRacingLane(own, twoWay({ closed: [shut(1000, 1600, -4, -.4)] }), [car('slow', 90, 1.9, 28)]); expect(own.index).toBe(0);
  });
});
