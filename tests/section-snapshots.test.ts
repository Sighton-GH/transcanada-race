/**
 * Development-only pictures of a section beyond Banff with its companions (opt-in).
 *
 * Streams a section's tiles on the NullEngine as corridor-snapshots.test.ts does and draws the
 * road, ground materials, trees and buildings from the driver's eye, from the roadside and from
 * above. Flat software rendering: a check of what stands where and in which colours, not of the
 * game's shaders. A package driven on its own must be registered before the world is built; a
 * race registers its sections as they come up (tests/section-companions.test.ts).
 *
 *   TCR_SECTION_SNAPSHOTS=brooks-saskatchewan:30000,97000;kenora-dryden:60000 \
 *   [TCR_SECTION_OUT=artifacts/temp/section-snapshots] \
 *   npx vitest run tests/section-snapshots.test.ts --silent=false
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { QUALITY } from '../src/render/quality';
import { crossSection } from '../src/world/carriageway';
import { loadWorld } from '../src/world/load-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { forgetSection, registerSection, type SectionCompanions, type SectionCorridorData } from '../src/world/section-registry';
import { nullScene, nullWorld } from './support/null-scene';
import { encodePng, prepareCardTextures, prepareSurfaceTextures, rasterScene, type RasterCamera } from './support/scene-raster';

const wanted = (process.env.TCR_SECTION_SNAPSHOTS ?? '').split(';').filter(Boolean).map(entry => {
  const [id = '', at = ''] = entry.split(':');
  return { id, chainages: at.split(',').map(Number).filter(Number.isFinite) };
});
const out = process.env.TCR_SECTION_OUT ?? 'artifacts/temp/section-snapshots';
const SKIP = /sky|dome|helper|probe/i;

describe.skipIf(!wanted.length)('section snapshots', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it.each(wanted)('draws $id', async ({ id, chainages }) => {
    mkdirSync(out, { recursive: true });
    const folder = `assets/geodata/hwy1-${id}/world`, routeId = `hwy1-${id}-dev-v1`;
    const fetcher: typeof fetch = async input => {
      const path = String(input);
      if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
      return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
    };
    vi.stubGlobal('fetch', fetcher);
    const { engine, scene, restore } = nullScene();
    try {
      const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
      const file = readdirSync(folder).find(name => /^companions-[0-9a-f]{16}\.json$/.test(name))!;
      const companions = JSON.parse(readFileSync(join(folder, file), 'utf8')) as SectionCompanions;
      registerSection(routeId, { companions, corridor: (route.data as unknown as { corridor: SectionCorridorData }).corridor });
      const world = nullWorld(scene, route, terrain, QUALITY.High, 'streamed');
      expect(await prepareCardTextures(scene)).toBeGreaterThan(0); await prepareSurfaceTextures();
      const noCollision = { addSurface: () => ({}), removeSurface: () => {} } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
      for (const chainage of chainages) {
        const viewer = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, noCollision, world, new AbortController().signal, undefined, 'handoff', chapterIndex, { waterLevelLocal: -1e6 });
        try {
          viewer.resetCoverage();
          expect((await viewer.prepareCoverage({ chainage, velocityMps: 30, latencySeconds: 4, brakingDecelerationMps2: 6 })).ready).toBe(true);
          const s = route.sample(chainage), c = crossSection(s.width), nx = Math.cos(s.heading), nz = -Math.sin(s.heading), lane = c.laneCentresM[0]!;
          const beside = (lateral: number, back: number, up: number) => ({ x: s.x + nx * lateral - Math.sin(s.heading) * back, y: s.y + up, z: s.z + nz * lateral - Math.cos(s.heading) * back });
          const cameras: [string, RasterCamera][] = [
            ['driver', { eye: beside(lane, 0, ROAD_SURFACE_RISE_M + 1.3), heading: s.heading, pitch: -.03, fovDeg: 70 }],
            ['right', { eye: beside(lane, 0, 2.2), heading: s.heading + .95, pitch: -.03, fovDeg: 70 }],
            ['above', { eye: beside(30, 260, 130), heading: s.heading, pitch: -.42, fovDeg: 62 }],
          ];
          for (const [name, camera] of cameras) {
            world.update(0, 0, 'summer', { x: camera.eye.x, z: camera.eye.z });
            const path = join(out, `${id}-km${(chainage / 1000).toFixed(1).padStart(5, '0')}-${name}.png`);
            writeFileSync(path, encodePng(rasterScene(scene, camera, { skip: SKIP })));
            process.stderr.write(`${path}: ${world.treeCount} trees\n`);
          }
        } finally { viewer.dispose(); }
      }
      world.dispose();
    } finally { forgetSection(routeId); restore(); scene.dispose(); engine.dispose(); }
  }, 1_800_000);
});
