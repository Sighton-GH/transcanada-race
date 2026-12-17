// Unit checks for the keyboard steering limit and the stability assist (G06.03, G08.06).
import { describe, expect, it } from 'vitest';
import { isCountersteer, keyboardGripShare, keyboardSteerCommand, keyboardSteerLimit, keyboardSteerShape, type SteeringMotion } from '../src/app/keyboard-steering';
import { getVehicleDefinition, stabilityReferenceYawRate, stabilityYawTorque } from '../src/vehicles';

const def = getVehicleDefinition('atlas-v16');
const motion = (speedMps: number, extra: Partial<SteeringMotion> = {}): SteeringMotion => ({ speedMps, lateralSpeedMps: 0, yawRate: 0,
  wheelbaseM: def.wheelbaseM, maxSteerRad: def.maxSteerRad, tyreGrip: def.tyreGrip, steeringHelp: true, ...extra });

describe('keyboard steering limit', () => {
  it('gives full lock when parking and less of the lock the faster the car goes', () => {
    expect(keyboardSteerLimit(motion(0), 1)).toBe(1);
    expect(keyboardSteerLimit(motion(5), 1)).toBe(1);
    const town = keyboardSteerLimit(motion(14), 1), highway = keyboardSteerLimit(motion(28), 1), fast = keyboardSteerLimit(motion(36), 1);
    expect(town).toBeLessThan(1); expect(highway).toBeLessThan(town); expect(fast).toBeLessThan(highway);
    expect(keyboardGripShare(10)).toBe(0.85); expect(keyboardGripShare(80)).toBe(0.72);
  });
  it('lets a countersteer key reach the angle that points the front wheels along the slide', () => {
    const sliding = motion(30, { lateralSpeedMps: 30 * Math.tan(15 * Math.PI / 180) });
    expect(isCountersteer(sliding, 1)).toBe(true); expect(isCountersteer(sliding, -1)).toBe(false);
    expect(keyboardSteerLimit(sliding, 1)).toBeGreaterThan(keyboardSteerLimit(sliding, -1) * 3);
    // A car turning with its tyres gripping is not sliding.
    expect(isCountersteer(motion(5, { yawRate: 1, lateralSpeedMps: 1.35 * 1.0 }), 1)).toBe(false);
  });
  it('lets a held key go past the grip limit to full lock, but keeps taps and countersteer capped', () => {
    expect(keyboardSteerCommand(0.5, 30, 0.2)).toBeCloseTo(keyboardSteerShape(0.5, 30) * 0.2, 10);
    expect(keyboardSteerCommand(1, 30, 0.2)).toBe(1);
    expect(keyboardSteerCommand(-1, 30, 0.2)).toBe(-1);
    expect(keyboardSteerCommand(0.9, 30, 0.2)).toBeGreaterThan(0.2 * keyboardSteerShape(0.9, 30));
    expect(keyboardSteerCommand(1, 30, 1, 0.3)).toBeCloseTo(0.3, 10);
  });
  it('is progressive at speed and linear when parking, never past full', () => {
    expect(keyboardSteerShape(0.3, 0)).toBeCloseTo(0.3, 10);
    expect(keyboardSteerShape(0.3, 30)).toBeLessThan(0.2);
    expect(keyboardSteerShape(-1, 30)).toBe(-1);
    expect(keyboardSteerShape(1, 30)).toBe(1);
  });
});

describe('stability assist', () => {
  const base = { speedMps: 30, lateralSpeedMps: 0, yawRate: 0, steeringAngleRad: 0.2, wheelbaseM: def.wheelbaseM, trackM: def.trackM,
    yawInertia: 4800, rearAxleM: def.wheelbaseM * def.frontWeightFraction, tyreGrip: 1.3, totalLoadN: def.massKg * 9.81 };
  it('never asks for more yaw than the tyres can carry', () => {
    const reference = stabilityReferenceYawRate(base);
    expect(reference).toBeCloseTo(0.9 * 1.3 * 9.80665 / 30, 6);
    expect(reference).toBeLessThan(30 / def.wheelbaseM * Math.tan(0.2));
    // Already turning at the grip limit: no push to turn harder.
    expect(stabilityYawTorque({ ...base, yawRate: reference })).toBeCloseTo(0, 6);
  });
  it('turns the nose back towards the direction of travel when the tail slides out', () => {
    const tailRight = stabilityYawTorque({ ...base, steeringAngleRad: 0, lateralSpeedMps: 30 * Math.tan(0.25), yawRate: 0 });
    expect(tailRight).toBeGreaterThan(0);
    const tailLeft = stabilityYawTorque({ ...base, steeringAngleRad: 0, lateralSpeedMps: -30 * Math.tan(0.25), yawRate: 0 });
    expect(tailLeft).toBeLessThan(0);
    expect(Math.abs(tailRight)).toBeLessThanOrEqual(0.3 * 1.3 * base.totalLoadN * def.trackM / 2 + 1e-6);
    expect(stabilityYawTorque({ ...base, speedMps: 1, lateralSpeedMps: 1 })).toBe(0);
  });
});
