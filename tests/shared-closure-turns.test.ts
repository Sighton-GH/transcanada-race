import { describe, expect, it } from 'vitest';
import { CLOSURE_DRIVING, LaneClosures } from '../src/ai/lane-closures';
import type { RoadScene } from '../src/world/road-scenes';
import type { WorldRoute } from '../src/world/route';

/**
 * A gate for the one-lane closure both directions take turns through, with no game and no autopilot: two queues of
 * synthetic drivers, the real updateTurns/signals/stopM, and the rules a driver follows at the line.
 */
const D = CLOSURE_DRIVING;
const scene = {
  id: 'gate', kind: 'roadworks', look: 'widening', seed: 1, side: 'right', lanesClosed: 1, shared: true,
  signsFromM: 563_700, taperFromM: 563_900, closedFromM: 563_940, closedToM: 564_000, endM: 564_000,
  postedKmh: 50, lineM: 1.8, outerM: 9.9, openLaneM: -1.8,
} as unknown as RoadScene;
const closures = () => { const c = new LaneClosures({} as WorldRoute); (c as unknown as { list: RoadScene[] }).list = [scene]; return c; };
const OPEN = scene.openLaneM, SPEED = 50 / 3.6, BODY_M = 6;

interface Car { id: string; direction: 1 | -1; progressM: number; speedMps: number; waitedS: number; through: boolean }

/** One queue of `n` drivers, nose to tail at their line, 8 m apart. */
function queue(direction: 1 | -1, n: number): Car[] {
  const line = direction > 0 ? scene.taperFromM - D.ownWaitM : scene.endM + D.oncomingWaitM;
  return Array.from({ length: n }, (_, i) => ({ id: `${direction > 0 ? 'ours' : 'theirs'}-${i}`, direction, progressM: line - direction * 8 * i, speedMps: 0, waitedS: 0, through: false }));
}

/** Whether the car's body is over the one open lane. */
const inside = (car: Car) => car.progressM > scene.taperFromM - BODY_M && car.progressM < scene.endM + BODY_M;

describe('a one-lane closure both directions take turns through', () => {
  it('drains both queues, gives each direction its turn, and never puts the two inside together', () => {
    const lc = closures(), cars = [...queue(1, 6), ...queue(-1, 6)], dt = .1;
    let t = 0, bothInside = 0, longestWait = 0, longestId = '';
    for (; t < 300 && cars.some(c => !c.through); t += dt) {
      const users = cars.map(c => ({ progressM: c.progressM, speedMps: c.speedMps, laneOffsetM: inside(c) ? OPEN : c.direction > 0 ? 1.8 : -1.8, direction: c.direction, racing: false }));
      lc.updateTurns(users, 563_500, t);
      const signal = lc.signals(scene);
      const inStretch = cars.filter(inside);
      if (inStretch.some(c => c.direction > 0) && inStretch.some(c => c.direction < 0)) bothInside++;
      for (const car of cars) {
        if (car.through) continue;
        if (inside(car)) {
          car.speedMps = SPEED; car.progressM += SPEED * dt * car.direction;
          if (car.direction > 0 ? car.progressM > scene.endM + BODY_M : car.progressM < scene.taperFromM - BODY_M) car.through = true;
          continue;
        }
        // Behind its line it stops when the light is red for it, or when something stands in the lane ahead.
        const green = car.direction > 0 ? signal.ours : signal.theirs;
        const stop = lc.stopM(car.progressM, car.direction, car.speedMps, car.direction > 0 ? 1.8 : -1.8, false);
        const roomM = stop === undefined ? Infinity : (stop - car.progressM) * car.direction;
        const canGo = green && (roomM > 2 || roomM === Infinity) && !cars.some(o => o !== car && o.direction === car.direction && !o.through && (o.progressM - car.progressM) * car.direction > 0 && Math.abs((o.progressM - car.progressM) * car.direction) < 9);
        if (canGo) { car.speedMps = Math.min(SPEED, car.speedMps + 2.5 * dt); car.waitedS = 0; }
        else { car.speedMps = Math.max(0, car.speedMps - 4 * dt); car.waitedS += dt; }
        const move = car.speedMps * dt;
        car.progressM += move * car.direction;
        if (car.waitedS > longestWait) { longestWait = car.waitedS; longestId = car.id; }
      }
    }
    const through = cars.filter(c => c.through).length;
    const byDirection = { ours: cars.filter(c => c.direction > 0 && c.through).length, theirs: cars.filter(c => c.direction < 0 && c.through).length };
    console.log(JSON.stringify({ t: +t.toFixed(1), through, byDirection, longestWait: +longestWait.toFixed(1), longestId, bothInside }));
    expect(through).toBe(cars.length);
    expect(byDirection.ours).toBeGreaterThan(0); expect(byDirection.theirs).toBeGreaterThan(0);
    expect(longestWait).toBeLessThanOrEqual(D.turnS + 12);
    expect(bothInside).toBe(0);
  }, 60_000);
});
