// @vitest-environment happy-dom
// Keyboard steering feel, measured headless (G06.03, G08.01, G08.06). Real InputController fed with
// KeyboardEvents, production PhysicsWorld (Rapier) on a flat plane; see tests/support/steering-harness.ts
// and docs/STEERING-FEEL.md. Not browser hardware evidence. The thresholds lock in the round-6 numbers;
// round 5 failed most of them (for example a 0.2 s tap at 100 km/h turned the car about 10 degrees and
// a key held for 1 s at 130 km/h ended in a 45-80 degree slide).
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
      expect(tap02.headingDeg).toBeLessThan(1.5);
      expect(tap10.settleS).toBeLessThan(0.75);
    }
  });

  it('a short tap is a small, predictable correction, smaller the faster the car goes', () => {
    expect(Math.abs(at(50).tap02.headingDeg)).toBeLessThan(5);
    expect(Math.abs(at(100).tap02.headingDeg)).toBeLessThan(2);
    expect(Math.abs(at(130).tap02.headingDeg)).toBeLessThan(1.5);
    expect(at(100).tap02.offsetM).toBeLessThan(0.6);
    expect(at(130).tap02.offsetM).toBeLessThan(0.5);
    expect(at(130).tap02.headingDeg).toBeLessThan(at(100).tap02.headingDeg);
    expect(at(100).tap02.headingDeg).toBeLessThan(at(50).tap02.headingDeg);
    for (const kmh of [50, 100, 130]) expect(at(kmh).tap02.headingDeg).toBeGreaterThan(0.2);
  });
  it('holding a key turns firmly to full lock, and with the stability assist on the car settles quickly with no swing back', () => {
    for (const kmh of [50, 100, 130]) {
      const m = at(kmh);
      // A held key now goes past the grip limit to full lock (user request, 17 Dec 2026), so the
      // tyres slip a little; the stability assist (on by default) keeps it from sliding out.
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
      expect(m.lane.reachS!, `${kmh} km/h lane change`).toBeLessThan(6);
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
  it('turns the wheel to full lock and slides past 10 degrees within 2 s at 100 km/h', async () => {
    for (const car of cars) {
      const rig = await SteeringRig.create(car, 100, { stability: false });
      try {
        rig.press('right'); rig.run(2);
        const slip = Math.max(...rig.trace.map(s => Math.abs(Math.atan2(s.lateral, Math.max(0.5, Math.abs(s.speed))) * 57.2958)));
        expect(slip, car).toBeGreaterThan(10);
      } finally { rig.dispose(); }
    }
  });
});
