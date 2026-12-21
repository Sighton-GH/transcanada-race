// Unit checks for keyboard and gamepad steering and the stability assist (G06.03, G08.06).
import { describe, expect, it } from 'vitest';
import { dynamicsLockRad, frontPeakSlipRad, SELF_STEER, SLIDE_DEADBAND_RAD, steeringCommand, steeringTargetRad, TARGET_SLIP_SHARE, type SteeringMotion } from '../src/app/keyboard-steering';
import { getVehicleDefinition, stabilityReferenceYawRate, stabilityYawTorque } from '../src/vehicles';

const def = getVehicleDefinition('atlas-v16');
const motion = (speedMps: number, extra: Partial<SteeringMotion> = {}): SteeringMotion => ({ speedMps, lateralSpeedMps: 0, yawRate: 0,
  wheelbaseM: def.wheelbaseM, maxSteerRad: def.maxSteerRad, tyreGrip: def.tyreGrip, steeringHelp: true, frontWeightFraction: def.frontWeightFraction,
  corneringStiffnessNPerRad: def.corneringStiffnessNPerRad, massKg: def.massKg, ...extra });

describe('grip-share steering', () => {
  it('turns the wheels in proportion to full lock when parking', () => {
    expect(steeringCommand(1, motion(0))).toBe(1);
    expect(steeringCommand(-0.5, motion(4))).toBeCloseTo(-0.5, 10);
  });
  it('asks for the same share of the front tyres\' peak slip at any speed above town speeds', () => {
    for (const v of [20, 30, 40]) {
      const m = motion(v);
      expect(steeringTargetRad(1, m)).toBeCloseTo(TARGET_SLIP_SHARE * frontPeakSlipRad(m), 10);
      expect(steeringTargetRad(-0.5, m)).toBeCloseTo(-0.5 * TARGET_SLIP_SHARE * frontPeakSlipRad(m), 10);
      expect(steeringCommand(1, m)).toBeLessThan(1);
    }
    // A peak at a few degrees of slip, as the stepVehicle tyre curve has for the roster.
    expect(frontPeakSlipRad(motion(30)) * 180 / Math.PI).toBeGreaterThan(3);
    expect(frontPeakSlipRad(motion(30)) * 180 / Math.PI).toBeLessThan(8);
    // Less grip (wet road, worn tyres) peaks at a smaller angle.
    expect(frontPeakSlipRad(motion(30, { tyreGrip: 0.8 }))).toBeLessThan(frontPeakSlipRad(motion(30)));
  });
  it('follows the turn while the input is held, and lets go of it when released', () => {
    const turning = motion(30, { yawRate: 0.3 });
    const a = def.wheelbaseM * (1 - def.frontWeightFraction);
    expect(steeringTargetRad(1, turning, 0, 0.3) - steeringTargetRad(1, motion(30))).toBeCloseTo(Math.atan2(a * 0.3, 30), 3);
    expect(steeringTargetRad(0, turning, 0, 0.3)).toBe(0);
  });
  it('eases off as the car rotates faster than the tyres can hold in a steady turn', () => {
    const steady = 0.9 * def.tyreGrip * 9.80665 / 30;
    expect(steeringTargetRad(1, motion(30, { yawRate: steady * 1.2 }), 0, 0)).toBeLessThan(steeringTargetRad(1, motion(30), 0, 0) * 0.5);
  });
  it('points the wheels along a sliding tail with no input (caster), and not in normal cornering', () => {
    const b = def.wheelbaseM * def.frontWeightFraction;
    const tailRight = motion(30, { lateralSpeedMps: 30 * Math.tan(15 * Math.PI / 180) });
    const rear = Math.atan2(tailRight.lateralSpeedMps - b * 0, 30);
    expect(steeringTargetRad(0, tailRight)).toBeCloseTo(SELF_STEER * (rear - SLIDE_DEADBAND_RAD), 6);
    expect(steeringTargetRad(0, motion(30, { lateralSpeedMps: 30 * Math.tan(2 * Math.PI / 180) }))).toBe(0);
  });
  it('with the stability assist off, a full input held on can go to full lock', () => {
    const m = motion(30, { stability: false });
    expect(steeringTargetRad(1, m, 1)).toBeCloseTo(dynamicsLockRad(m), 10);
    expect(steeringTargetRad(1, m, 0.5)).toBeLessThan(dynamicsLockRad(m));
    expect(steeringCommand(1, m, 1)).toBe(1);
  });
  it('never asks past the lock and survives bad numbers', () => {
    const m = motion(30, { lateralSpeedMps: 30 });
    expect(Math.abs(steeringCommand(-1, m))).toBeLessThanOrEqual(1);
    expect(steeringCommand(Number.NaN, motion(30))).toBe(0);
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
