// Tyres that peak and then slide (realism audit item 1, 17 Dec 2026). G06.01.
import { describe, expect, it } from 'vitest';
import { axleLoadSensitiveGrip, FRONT_SLIDING_GRIP_RATIO, SLIDING_GRIP_RATIO, tyreLateralForce } from '../src/vehicles';

describe('lateral tyre force with a peak and a slide', () => {
  const C = 115000, D = 10000, linear = D / C; // slip (rad) where a straight-line tyre reaches the budget
  it('is unchanged below 80% of the grip budget, so normal driving feels the same', () => {
    for (const slip of [0, .1, .3, .5, .8].map(k => k * linear)) expect(tyreLateralForce(C, slip, D)).toBeCloseTo(C * slip, 6);
  });
  it('peaks at the full budget at about 1.2 times the linear limit slip, then falls as the tyre slides', () => {
    expect(tyreLateralForce(C, 1.2 * linear, D)).toBeCloseTo(D, 6);
    expect(tyreLateralForce(C, 1.0 * linear, D)).toBeLessThan(D);
    expect(tyreLateralForce(C, 2.5 * linear, D)).toBeLessThan(D);
    expect(tyreLateralForce(C, 8 * linear, D)).toBeCloseTo(D * SLIDING_GRIP_RATIO, 1);
    for (let k = 1.2; k < 8; k += .2) expect(tyreLateralForce(C, (k + .2) * linear, D)).toBeLessThanOrEqual(tyreLateralForce(C, k * linear, D) + 1e-9);
  });
  it('front tyres can be set to hold their peak', () => {
    expect(tyreLateralForce(C, 8 * linear, D, FRONT_SLIDING_GRIP_RATIO)).toBeCloseTo(D * FRONT_SLIDING_GRIP_RATIO, 6);
  });
  it('is odd in slip, never exceeds the budget and is zero without grip', () => {
    for (let slip = -.6; slip <= .6; slip += .01) {
      expect(tyreLateralForce(C, -slip, D)).toBeCloseTo(-tyreLateralForce(C, slip, D), 9);
      expect(Math.abs(tyreLateralForce(C, slip, D))).toBeLessThanOrEqual(D + 1e-9);
    }
    expect(tyreLateralForce(C, .1, 0)).toBe(0);
    expect(tyreLateralForce(C, Number.NaN, D)).toBe(0);
  });
});

describe('tyre load sensitivity', () => {
  it('an evenly loaded axle keeps its full load as grip', () => {
    expect(axleLoadSensitiveGrip(4000, 4000)).toBeCloseTo(8000, 9);
  });
  it('moving load onto one wheel lowers the axle grip, more as the transfer grows', () => {
    const mild = axleLoadSensitiveGrip(5000, 3000), hard = axleLoadSensitiveGrip(6500, 1500);
    expect(mild).toBeLessThan(8000); expect(hard).toBeLessThan(mild);
    expect(hard).toBeGreaterThan(8000 * .9);
  });
  it('an unloaded axle has no grip', () => {
    expect(axleLoadSensitiveGrip(0, 0)).toBe(0);
    expect(axleLoadSensitiveGrip(-5, 0)).toBe(0);
  });
});
