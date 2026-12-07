import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { calibrateVehicle, VEHICLES } from '../src/vehicles';

describe('closed fictional vehicle calibration measurements (G05/G06)', () => {
  it('measures all archetypes without treating unsupported reference claims as calibrated evidence', () => {
    const measurements = VEHICLES.map(def => calibrateVehicle(def));
    for (const m of measurements) {
      expect(m.acceleration100S).not.toBeNull(); expect(m.acceleration200S).not.toBeNull();
      expect(m.braking100To0M).toBeGreaterThan(10); expect(m.braking100To0M).toBeLessThan(100);
      expect(m.observedPeakKmh).toBeGreaterThan(200); expect(m.observedPeakKmh).toBeLessThan(600);
      expect(Number.isFinite(m.thermalPeakC)).toBe(true);
    }
    if (process.env.TCR_WRITE_CALIBRATION === '1') {
      const sourceHash = createHash('sha256');
      for (const file of readdirSync('src/vehicles').sort()) sourceHash.update(file).update(readFileSync(`src/vehicles/${file}`));
      const report = {
        schemaVersion: 1, createdAt: new Date().toISOString(), baseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
        sourceSha256: sourceHash.digest('hex'), environment: { node: process.version, platform: process.platform, arch: process.arch },
        verdict: 'DEVELOPMENT MEASUREMENTS — G05/G06 NOT ACCEPTED',
        limitations: ['Synthetic level-road model only; not Rapier collision or complete road surface.', 'Manufacturer acceleration claims have differing rollout/tyre/test conditions; comparable calibration remains open.', 'No finished vehicle art or complete homologation dossier.', 'Terminal speed during finite-duration full-power run is not a verified top-speed record.'],
        measurements,
      };
      writeFileSync('assets/vehicle-reference-data/calibration.json', JSON.stringify(report, null, 2) + '\n');
    }
  });
});
