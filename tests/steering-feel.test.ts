// @vitest-environment happy-dom
// Keyboard steering feel, measured headless (G06.03, G08.01, G08.06). Real InputController fed with
// KeyboardEvents, production PhysicsWorld (Rapier) on a flat plane; see tests/support/steering-harness.ts
// and docs/STEERING-FEEL.md. Not browser hardware evidence. Round 5 failed most of these (a 0.2 s tap at
// 100 km/h turned the car about 10 degrees; a key held for 1 s at 130 km/h ended in a 45-80 degree slide).
// The 21 December 2026 grip-share steering adds the response checks: before it a held key did almost
// nothing for 0.3 s, then swung the nose about 40% past the turn it settled into.
import { beforeAll, describe, expect, it } from 'vitest';
import { measureCar, slide, SteeringRig, type CarFeel } from './support/steering-harness';

const cars = ['atlas-v16', 'northstar-rs'];
const measured = new Map<string, CarFeel>();
beforeAll(async () => {
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, writable: true, value: () => [] });
  for (const car of cars) measured.set(car, await measureCar(car));
}, 120000);

describe.each(cars)('keyboard steering feel: %s', car => {
  const at = (kmh: number) => measured.get(car)!.speeds[kmh]!;
  it('turns promptly into highway bends while keeping short corrections small', () => {
    for (const [kmh, minimumYaw] of [[100, 7], [130, 4.3]] as const) {
      const { tap02, tap03, tap10 } = at(kmh);
      expect(tap03.peakYawDegS).toBeGreaterThan(minimumYaw);
      expect(tap02.headingDeg).toBeLessThan(kmh === 100 ? 2 : 1.6);
      expect(tap10.settleS).toBeLessThan(0.75);
    }
  });

  it('a short tap is a small, predictable correction, smaller the faster the car goes', () => {
    expect(Math.abs(at(50).tap02.headingDeg)).toBeLessThan(5);
    expect(Math.abs(at(100).tap02.headingDeg)).toBeLessThan(2);
    expect(Math.abs(at(130).tap02.headingDeg)).toBeLessThan(1.5);
    expect(at(100).tap02.offsetM).toBeLessThan(0.6);
    expect(at(130).tap02.offsetM).toBeLessThan(0.6);
    expect(at(130).tap02.headingDeg).toBeLessThan(at(100).tap02.headingDeg);
    expect(at(100).tap02.headingDeg).toBeLessThan(at(50).tap02.headingDeg);
    for (const kmh of [50, 100, 130]) expect(at(kmh).tap02.headingDeg).toBeGreaterThan(0.2);
  });
  it('holding a key turns firmly at the grip limit, and with the stability assist on the car settles quickly with no swing back', () => {
    for (const kmh of [50, 100, 130]) {
      const m = at(kmh);
      // A held key asks for the front tyres' peak grip (21 Dec 2026), so the tyres slip a little
      // and the stability assist (on by default) keeps it from sliding out.
      expect(m.tap10.peakBetaDeg, `${kmh} km/h sideslip`).toBeLessThan(8);
      expect(m.tap10.overshootPct, `${kmh} km/h overshoot`).toBeLessThan(10);
      expect(m.tap03.overshootPct, `${kmh} km/h overshoot`).toBeLessThan(10);
      expect(m.tap10.settleS, `${kmh} km/h settle`).toBeLessThan(1);
      // A held key still makes a real turn: at least 0.5 g after 1 s.
      expect(m.tap10.peakYawDegS / 57.2958 * kmh / 3.6, `${kmh} km/h lateral`).toBeGreaterThan(4.9);
    }
  });
  it('changes lane with taps and holds a 1000 m curve without weaving', () => {
    for (const kmh of [50, 100, 130]) {
      const m = at(kmh);
      expect(m.lane.reachS, `${kmh} km/h lane change`).not.toBeNull();
      // The harness player chatters left and right every 0.2 s near the lane centre, so at 50 km/h it
      // can take a little longer to stay inside 0.3 m; the car itself stays within about 0.4 m.
      expect(m.lane.reachS!, `${kmh} km/h lane change`).toBeLessThan(7.5);
      expect(m.lane.overshootM, `${kmh} km/h lane overshoot`).toBeLessThan(0.6);
      expect(m.lane.crossings, `${kmh} km/h weaving`).toBeLessThanOrEqual(3);
      expect(m.lane.rmsM, `${kmh} km/h lane hold`).toBeLessThan(0.3);
      expect(m.curve.rmsM, `${kmh} km/h curve`).toBeLessThan(0.4);
      expect(m.curve.maxM, `${kmh} km/h curve`).toBeLessThan(0.6);
    }
  });
  it('recovers from a 15 degree slide with or without countersteer, and lifting off does not snap the tail', () => {
    for (const kmh of [50, 100, 130]) {
      const m = at(kmh);
      for (const s of [m.slideFree, m.slideCounter]) {
        expect(s.spun, `${kmh} km/h spin`).toBe(false);
        expect(s.recoverS, `${kmh} km/h recovery`).not.toBeNull();
        expect(s.recoverS!, `${kmh} km/h recovery`).toBeLessThan(2);
      }
      expect(m.lift.betaChangeDeg, `${kmh} km/h lift-off`).toBeLessThan(3);
    }
  });
  it('answers a held key at once and settles into the turn without swinging past it', async () => {
    for (const kmh of [70, 100, 130, 160]) {
      const rig = await SteeringRig.create(car, kmh);
      try {
        rig.press('right'); rig.run(2);
        const yaw = (t: number) => rig.trace[Math.round(t * 120) - 1]!.yawRate;
        const steady = yaw(2), peak = Math.max(...rig.trace.map(s => s.yawRate));
        // Before 21 Dec 2026: 19-40% of the turn after 0.3 s, and 12-67% swing past it.
        expect(yaw(0.3) / steady, `${kmh} km/h response at 0.3 s`).toBeGreaterThan(0.5);
        expect(yaw(0.5) / steady, `${kmh} km/h response at 0.5 s`).toBeGreaterThan(0.9);
        expect(peak / steady, `${kmh} km/h swing past the turn`).toBeLessThan(1.1);
        // Lifting the key straightens the car within half a second.
        rig.press(null); rig.run(0.5);
        expect(Math.abs(rig.trace.at(-1)!.yawRate) / steady, `${kmh} km/h after release`).toBeLessThan(0.06);
      } finally { rig.dispose(); }
    }
  });
  it('still turns tightly at parking speed', () => {
    expect(measured.get(car)!.uTurnM).toBeLessThan(5.5);
  });
});

describe('countersteer with the stability assist switched off', () => {
  it('catches a 25 degree slide at 130 km/h without spinning', async () => {
    for (const car of cars) {
      const s = await slide(car, 130, true, 25, { stability: false });
      expect(s.spun, car).toBe(false);
      expect(s.recoverS, car).not.toBeNull();
      expect(s.recoverS!, car).toBeLessThan(3);
    }
  });
});

describe('a held key can slide the car out (stability assist off)', () => {
  it('turns the wheel on to full lock and the tail steps out past 7 degrees within 2 s at 100 km/h', async () => {
    for (const car of cars) {
      const rig = await SteeringRig.create(car, 100, { stability: false });
      try {
        rig.press('right'); rig.run(2);
        const slip = Math.max(...rig.trace.map(s => Math.abs(Math.atan2(s.lateral, Math.max(0.5, Math.abs(s.speed))) * 57.2958)));
        expect(slip, car).toBeGreaterThan(7);
      } finally { rig.dispose(); }
    }
  });
});

describe('gamepad steering', () => {
  it('follows the stick within a fifth of a second and full stick is a turn at the grip limit', async () => {
    for (const car of cars) {
      let stick = 0;
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, writable: true, value: () => [{ connected: true, axes: [stick], buttons: [] }] });
      const rig = await SteeringRig.create(car, 100);
      try {
        stick = 1; rig.run(2);
        const steady = rig.trace.at(-1)!.yawRate, reached = rig.trace.find(s => s.yawRate > 0.9 * steady)!.t;
        expect(reached, car).toBeLessThan(0.3);
        expect(Math.max(...rig.trace.map(s => s.yawRate)) / steady, car).toBeLessThan(1.1);
        expect(steady * 100 / 3.6 / 9.80665, car).toBeGreaterThan(1);
      } finally {
        rig.dispose();
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, writable: true, value: () => [] });
      }
    }
  });
});
