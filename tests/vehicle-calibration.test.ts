import { beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { calibrateVehicle, VEHICLES } from '../src/vehicles';
import type { CalibrationResult } from '../src/vehicles/calibration';

describe('closed fictional vehicle calibration measurements (G05/G06)', () => {
  let measurements: CalibrationResult[];
  beforeAll(() => { measurements = VEHICLES.map(def => calibrateVehicle(def)); });
  it('measures all archetypes without treating unsupported reference claims as calibrated evidence', () => {
    for (const m of measurements) {
      expect(m.acceleration100S).not.toBeNull(); expect(m.acceleration200S).not.toBeNull(); expect(m.acceleration300S).not.toBeNull();
      expect(m.braking100To0M).toBeGreaterThan(10); expect(m.braking100To0M).toBeLessThan(100);
      expect(m.observedPeakKmh).toBeGreaterThan(200); expect(m.observedPeakKmh).toBeLessThan(600);
      expect(Number.isFinite(m.thermalPeakC)).toBe(true); expect(m.brakingStopReached).toBe(true);
      expect(m.oneFootRolloutTimeS).toBeGreaterThan(0.1); expect(m.oneFootRolloutTimeS).toBeLessThan(0.6);
      expect(m.acceleration100WithRolloutS).toBeCloseTo(m.acceleration100S! - m.oneFootRolloutTimeS!, 12);
      expect(m.acceleration200WithRolloutS).toBeCloseTo(m.acceleration200S! - m.oneFootRolloutTimeS!, 12);
      expect(m.acceleration300WithRolloutS).toBeCloseTo(m.acceleration300S! - m.oneFootRolloutTimeS!, 12);
    }
    if (process.env.TCR_WRITE_CALIBRATION === '1') {
      const sourceHash = createHash('sha256');
      for (const file of readdirSync('src/vehicles').sort()) sourceHash.update(file).update(readFileSync('src/vehicles/' + file));
      const report = {
        schemaVersion: 2, createdAt: new Date().toISOString(), baseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
        sourceSha256: sourceHash.digest('hex'), environment: { node: process.version, platform: process.platform, arch: process.arch },
        verdict: 'DEVELOPMENT MEASUREMENTS — G05/G06 NOT ACCEPTED',
        recovery: 'Harness reconstructed from retained source after workspace loss. This file contains a newly executed run, not recreated historical raw evidence.',
        fixtureConditions: { fixedDtS: 1 / 120, gradeRad: 0, airDensityKgPerM3: 1.225, ambientTemperatureC: 18, gripMultiplier: 1, driverMassAddedKg: 0, tuning: 'stock sport tyre; estimated tyre-force curves', assists: 'ABS, traction, stability, automatic gearbox and steering enabled', input: 'full throttle, performance mode, no nitro; full starting fuel/battery' },
        limitations: ['Synthetic level-road model only; not Rapier collision or complete road surface.', 'Undisclosed acceleration methods expose both timing errors without a tolerance verdict.', 'Matched rollout does not reproduce every factory tyre, driver/test mass, weather, charge state or control strategy.', 'Primary road-car statements do not establish complete art/handling or universal registration.', 'Finite-duration peak is an envelope diagnostic, not a verified real top-speed record.', 'Braking errors are diagnostic; exact manufacturer conditions may differ.'],
        measurements,
      };
      writeFileSync('assets/vehicle-reference-data/calibration.json', JSON.stringify(report, null, 2) + '\n');
    }
  });
  it('excludes exactly one foot only for the reference which discloses rollout', () => {
    const result = measurements.find(m => m.vehicleId === 'aurora-e')!;
    expect(result.referenceTiming).toBe('one-foot-rollout'); expect(result.reference100S).toBe(1.81); expect(result.reference200S).toBe(4.42);
    expect(result.comparison100).toBe(Math.abs(result.rolloutError100Percent!) <= 10 ? 'WITHIN PROVISIONAL TOLERANCE' : 'OUTSIDE PROVISIONAL TOLERANCE');
    expect(result.comparison200).toBe(Math.abs(result.rolloutError200Percent!) <= 10 ? 'WITHIN PROVISIONAL TOLERANCE' : 'OUTSIDE PROVISIONAL TOLERANCE');
    expect(Math.abs(result.standingError100Percent! - result.rolloutError100Percent!)).toBeGreaterThan(5);
  });
  it('keeps undisclosed timing unresolved even when a coincidental numerical result is close', () => {
    for (const result of measurements.filter(m => m.referenceTiming === 'undisclosed')) {
      expect(result.comparison100).toBe(result.reference100S === null ? 'NO COMPARABLE TARGET' : 'TEST PROTOCOL UNDISCLOSED');
      expect(result.comparison200).toBe(result.reference200S === null ? 'NO COMPARABLE TARGET' : 'TEST PROTOCOL UNDISCLOSED');
    }
    expect(measurements.find(m => m.vehicleId === 'kestrel-918')!.reference200S).toBe(7.3);
  });
  it('checks the independently published 300 km/h point after the 100/200-based effective torque fit', () => {
    const result = measurements.find(m => m.vehicleId === 'aurora-e')!;
    expect(result.reference300S).toBe(9.22); expect(Math.abs(result.rolloutError300Percent!)).toBeLessThanOrEqual(10);
    expect(result.comparison300).toBe('WITHIN PROVISIONAL TOLERANCE');
  });
  it('compares stock customer envelopes without silently using record cars or theoretical maxima', () => {
    expect(measurements.find(m => m.vehicleId === 'aurora-e')!.referenceTopSpeedKmh).toBe(352);
    expect(measurements.find(m => m.vehicleId === 'monarch-ss')!.referenceTopSpeedKmh).toBe(415);
    expect(measurements.find(m => m.vehicleId === 'atlas-v16')!.referenceTopSpeedKmh).toBe(440);
    for (const id of ['northstar-rs', 'boreal-absolut', 'meridian-h']) {
      const result = measurements.find(m => m.vehicleId === id)!;
      expect(result.referenceTopSpeedKmh).toBeNull(); expect(result.topSpeedComparison).toBe('NO COMPARABLE TARGET');
    }
  });
  it('rejects copied definitions whose changed parameters the registry-based dynamics would not actually simulate', () => {
    expect(() => calibrateVehicle({ ...VEHICLES[0]!, massKg: 100 }, 15)).toThrow('registered vehicle definition');
  });
});
