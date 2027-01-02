import { expect, it } from 'vitest';
import { PreviewSteering } from '../src/ai/flat-out-steering';
import { getVehicleDefinition } from '../src/vehicles';

it('reuses identical steering solves across drivers without sharing incompatible definitions or stability', () => {
  const base = getVehicleDefinition('atlas-v16');
  let reads = 0;
  const def = { ...base, get corneringStiffnessNPerRad() { reads++; return base.corneringStiffnessNPerRad; } };
  const angle = (driver: PreviewSteering, stability = true, vehicle = def) =>
    driver.angle(vehicle, stability, 52, .3, .2, -.03, .01, () => .001);
  const first = angle(new PreviewSteering()), initialReads = reads;
  expect(initialReads).toBeGreaterThan(0);
  expect(angle(new PreviewSteering())).toBe(first);
  expect(reads).toBe(initialReads);
  expect(Number.isFinite(angle(new PreviewSteering(), false))).toBe(true);
  expect(reads).toBeGreaterThan(initialReads);
  const changedReads = reads;
  expect(angle(new PreviewSteering(), true, { ...def, get corneringStiffnessNPerRad() { reads++; return base.corneringStiffnessNPerRad * .8; } })).not.toBe(first);
  expect(reads).toBeGreaterThan(changedReads);
});
