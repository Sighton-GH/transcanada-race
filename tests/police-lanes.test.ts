/** G12: a police unit on a call keeps its speed when it changes lanes. */
import { describe, expect, it } from 'vitest';
import type { RouteFollowerObstacle } from '../src/ai/physical-agents';
import { pickLane, type LanePick } from '../src/ai/police-driving';

const LANES = [1.6, -2.1], SHOULDER = 5.4;
/** In the fast lane at 180 km/h, 230 m behind a player on the shoulder. */
const unit: LanePick = { id: 'police-2', progressM: 1000, lateralM: -2.1, speedMps: 50, widthM: 2, lengthM: 5, goalM: SHOULDER, lanesM: LANES, horizonM: 220, topMps: 60, quarryId: 'player' };
const car = (aheadM: number, laneOffsetM: number, speedMps = 18): RouteFollowerObstacle => ({ id: 'traffic-7', progressM: 1000 + aheadM, laneOffsetM, speedMps, direction: 1, widthM: 1.9, lengthM: 4.6 });

describe('a lane on the far side of a slower car', () => {
  it('waits until the car is passed, so that the unit does not come up behind it half-way across', () => {
    // It takes 2.4 s to cross behind it, in which it comes 75 m nearer.
    for (const ahead of [15, 40, 70, 80]) expect(pickLane(unit, [car(ahead, 1.6)]), `${ahead} m`).toBe(-2.1);
    expect(pickLane(unit, [car(-25, 1.6)])).toBe(SHOULDER);
  });
  it('is taken when there is room to cross, or nobody slower', () => {
    expect(pickLane(unit, [])).toBe(SHOULDER); expect(pickLane(unit, [car(170, 1.6)])).toBe(SHOULDER); expect(pickLane(unit, [car(40, 1.6, 50)])).toBe(SHOULDER);
  });
});
