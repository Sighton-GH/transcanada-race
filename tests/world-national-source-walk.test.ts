import { expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { assertNationalSeam, nationalCollisionBlockers, nationalSampleGeodetic, parseNationalManifest, readNationalPackage } from '../src/world/national-data';
import type { NationalTileData } from '../src/world/national-data';
import { geodesicDistance, geodeticToEcef, LocalFrame } from '../src/world/geodesy';

it('walks every actual Ottawa-v2 candidate through the runtime decoder without promoting unresolved surfaces', async () => {
  const path = 'assets/geodata/national-packages-ottawa-v2/manifest.json', manifestBytes = readFileSync(path);
  const manifest = parseNationalManifest(JSON.parse(manifestBytes.toString()));
  const fetcher = (async (url: string | URL | Request) => new Response(Uint8Array.from(readFileSync(String(url))))) as typeof fetch;
  let previous: Readonly<NationalTileData> | undefined, samples = 0, unresolvedRoadSamples = 0, maximumStepM = 0, maximumAbsoluteScaleErrorM = 0, maximumFractionalScaleError = 0, maximumSeamM = 0, maximumFrameRoundTripM = 0, installedEligible = 0;
  const packages: { id: string; compressedSha256: string; contentSha256: string; samples: number; blockers: number }[] = [];
  const failures: { id: string; message: string }[] = [];
  for (const descriptor of manifest.tiles) {
    try {
      const tile = await readNationalPackage(descriptor, manifest, descriptor.path, { fetcher });
      const blockers = nationalCollisionBlockers(manifest, descriptor, tile);
      if (!blockers.length) installedEligible++;
      packages.push({ id: tile.id, compressedSha256: descriptor.sha256, contentSha256: descriptor.contentSha256, samples: tile.samples.length, blockers: blockers.length });
      samples += tile.samples.length; unresolvedRoadSamples += tile.samples.filter(row => row[5] === null).length;
      const frame = new LocalFrame(nationalSampleGeodetic(tile.samples[0]!));
      for (let i = 0; i < tile.samples.length; i++) {
        const sample = tile.samples[i]!, p = nationalSampleGeodetic(sample), global = geodeticToEcef(p), roundTrip = frame.localToEcef(frame.ecefToLocal(global));
        maximumFrameRoundTripM = Math.max(maximumFrameRoundTripM, Math.hypot(global.x - roundTrip.x, global.y - roundTrip.y, global.z - roundTrip.z));
        if (i) {
          const before = tile.samples[i - 1]!, step = sample[2] - before[2];
          const error = Math.abs(geodesicDistance(nationalSampleGeodetic(before), p) - step);
          maximumStepM = Math.max(maximumStepM, step); maximumAbsoluteScaleErrorM = Math.max(maximumAbsoluteScaleErrorM, error); maximumFractionalScaleError = Math.max(maximumFractionalScaleError, error / step);
        }
      }
      if (previous) {
        assertNationalSeam(previous, tile);
        const a = geodeticToEcef(nationalSampleGeodetic(previous.samples.at(-1)!)), b = geodeticToEcef(nationalSampleGeodetic(tile.samples[0]!));
        maximumSeamM = Math.max(maximumSeamM, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
      }
      previous = tile;
    } catch (error) { failures.push({ id: descriptor.id, message: String(error) }); previous = undefined; }
  }
  const report = {
    recordedAt: new Date().toISOString(), status: failures.length ? 'FAIL' : 'PASS', scope: 'Offline source-package decoding, integrity, local horizontal scale, source seams and numeric frame transforms. This is NOT a collision/visual/driven national traversal.',
    manifest: { path, sha256: createHash('sha256').update(manifestBytes).digest('hex'), candidateContentSha256: manifest.candidateContentSha256, canonicalLengthMetres: manifest.canonicalLengthMetres },
    implementation: Object.fromEntries(['src/world/geodesy.ts', 'src/world/national-data.ts', 'src/world/national-streaming.ts', 'tests/world-national-source-walk.test.ts'].map(file => [file, createHash('sha256').update(readFileSync(file)).digest('hex')])),
    packageCount: packages.length, samples, unresolvedRoadSamples, installedEligible, maximumStepM, maximumAbsoluteScaleErrorM, maximumFractionalScaleError, maximumSeamM, maximumFrameRoundTripM, packages, failures,
  };
  if (process.env.NATIONAL_SOURCE_EVIDENCE === '1') writeFileSync('evidence/world-national-source-walk.json', JSON.stringify(report, null, 2) + '\n');
  expect(failures).toEqual([]); expect(packages.length).toBe(234); expect(samples).toBeGreaterThan(480000); expect(unresolvedRoadSamples).toBe(samples); expect(installedEligible).toBe(0); expect(maximumSeamM).toBeLessThanOrEqual(.02); expect(maximumFrameRoundTripM).toBeLessThan(1e-7);
}, 60000);
