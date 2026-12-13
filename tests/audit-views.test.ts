/**
 * Development-only comparison views (opt-in), used by scripts/compare-renders.mjs.
 *
 * Renders the same camera spots (driver's eye, chase, roadside, overhead) at a list of
 * chainages so two versions of the game can be put side by side. It is written to run
 * unchanged on older commits too (the original game at 8c6f1ec has no carriageway
 * module), so it only uses APIs both versions share and probes the newer ones.
 * Like corridor-snapshots, it is a software-rasterised geometry and colour check of the
 * scene the game builds, not GPU, shader or texture evidence.
 *
 *   TCR_AUDIT_WORLD=assets/geodata/hope-drive/world TCR_AUDIT_OUT=artifacts/temp/audit \
 *   [TCR_AUDIT_CHAINAGES=1200,24700] [TCR_AUDIT_OVERHEAD_M=35] npx vitest run tests/audit-views.test.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createCarVisual } from '../src/render/car';
import { QUALITY } from '../src/render/quality';
import { getVehicleDefinition } from '../src/vehicles';
import { loadWorld } from '../src/world/load-world';
import { nullScene, nullWorld } from './support/null-scene';
import * as raster from './support/scene-raster';
import { chaseCamera, encodePng, rasterScene, tagCounts, type RasterCamera } from './support/scene-raster';

const folder = process.env.TCR_AUDIT_WORLD;
const out = process.env.TCR_AUDIT_OUT ?? 'artifacts/temp/audit-views';
const overheadM = Number(process.env.TCR_AUDIT_OVERHEAD_M ?? 35);
const width = Number(process.env.TCR_AUDIT_WIDTH ?? 1280), height = Number(process.env.TCR_AUDIT_HEIGHT ?? 720);
const chainages = (process.env.TCR_AUDIT_CHAINAGES ?? '1200,24700,45500').split(',').map(Number).filter(Number.isFinite);
const SKIP = /sky|dome|helper|probe/i, UNDERSIDE = /^(source-backed-road|streamed-road|road-marking)/;
const TAGS: Array<[string, RegExp]> = [['road', /^(source-backed-road|streamed-road)/], ['shoulder', /^(road-shoulders|streamed-shoulder)/], ['marking', /^road-marking/],
  ['terrain', /^(source-terrain|streamed-terrain)/], ['water', /water|sound/i], ['tree', /tree|trunk|forest|conifer|foliage/i], ['other', /./]];

/** Cross-section probe: the newer carriageway module when present, else the original game's lane rule. */
interface Lanes { laneM: number; outsideM: number; source: string }
async function laneRule(): Promise<(widthM: number) => Lanes> {
  const path = '../src/world/carriageway';
  try {
    const mod = await import(/* @vite-ignore */ path) as { crossSection?: (w: number) => { laneCentresM: number[]; vergeRightM: number } };
    if (mod.crossSection) return w => { const c = mod.crossSection!(w); return { laneM: c.laneCentresM[0]!, outsideM: c.vergeRightM, source: 'carriageway' }; };
  } catch { /* the original game has no carriageway module */ }
  // Original game: the player spawns at min(2.2, 0.23 width) right of the centreline (src/app/game.ts spawnVehicle).
  return w => ({ laneM: Math.min(2.2, w * .23), outsideM: w / 2 + 1, source: 'original-spawn-rule' });
}

it.skipIf(!folder)('renders comparison views along the Hope drive', async () => {
  mkdirSync(out, { recursive: true });
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder!, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { engine, scene, restore } = nullScene();
  const shots: Array<{ file: string; caption: string; data: Record<string, unknown> }> = [];
  try {
    const lanes = await laneRule();
    const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
    const world = nullWorld(scene, route, terrain, QUALITY.High, 'streamed');
    // Texture-mean colours and painted foliage cards, when this rasteriser has them (both sides of a comparison use the same one).
    const prepare = raster as unknown as { prepareSurfaceTextures?: () => Promise<number>; prepareCardTextures?: (s: typeof scene) => Promise<number> };
    if (process.env.TCR_AUDIT_TEXTURES === '1') { await prepare.prepareSurfaceTextures?.(); await prepare.prepareCardTextures?.(scene); }
    const model = getVehicleDefinition('atlas-v16');
    const car = createCarVisual(scene, model, true);
    const surfaces = { useStreamedSurfaces: world.useStreamedSurfaces, installStreamedSurface: world.installStreamedSurface };
    const noCollision = { addSurface: () => ({}), removeSurface: () => {} } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
    const shoot = (file: string, camera: RasterCamera, caption: string, data: Record<string, unknown>, clearTreesM = 0) => {
      world.update(0, 0, 'summer', { x: camera.eye.x, z: camera.eye.z });
      const image = rasterScene(scene, camera, { width, height, skip: SKIP, undersideCheck: UNDERSIDE, tags: TAGS, clearAroundEye: { radiusM: clearTreesM, pattern: /tree|trunk|forest|conifer|foliage/i } });
      writeFileSync(join(out, file), encodePng(image));
      shots.push({ file, caption, data: { ...data, trees: world.treeCount, undersidePixels: image.undersidePixels, pixels: tagCounts(image) } });
    };
    for (const chainage of chainages.filter(v => v > 0 && v < route.length - 50).sort((a, b) => a - b)) {
      // Same grading argument the game passes (src/app/game.ts); older versions ignore it.
      const install = WorldStreamingPilot.install as unknown as (...args: unknown[]) => Promise<WorldStreamingPilot>;
      const viewer = await install(route, manifest.route.sha256, manifest.terrain!.sha256, noCollision, surfaces, new AbortController().signal, undefined, 'handoff', chapterIndex, { waterLevelLocal: terrain.waterLevelLocal });
      try {
        viewer.resetCoverage();
        const ready = await viewer.prepareCoverage({ chainage, velocityMps: 30, latencySeconds: 4, brakingDecelerationMps2: 6 });
        expect(ready.ready).toBe(true);
        const s = route.sample(chainage), lane = lanes(s.width), nx = Math.cos(s.heading), nz = -Math.sin(s.heading);
        const position = { x: s.x + nx * lane.laneM, y: s.y + .12 + model.cogHeightM, z: s.z + nz * lane.laneM };
        car.root.position.set(position.x, position.y, position.z);
        car.root.rotationQuaternion = Quaternion.FromEulerAngles(0, s.heading, 0);
        const km = (chainage / 1000).toFixed(1).padStart(5, '0');
        const facts = { chainage, widthM: +s.width.toFixed(2), structure: s.structure ?? 'none', laneM: +lane.laneM.toFixed(2), laneRule: lane.source };
        shoot(`km${km}-chase.png`, chaseCamera(position, s.heading), `Chase view, km ${km}`, facts);
        const eye = Vector3.TransformCoordinates(car.cockpitEye, car.root.computeWorldMatrix(true));
        car.root.setEnabled(false);
        shoot(`km${km}-driver.png`, { eye: { x: eye.x, y: eye.y, z: eye.z }, heading: s.heading, pitch: -.04, fovDeg: 70 }, `Driver's eye, km ${km} (car hidden)`, facts);
        shoot(`km${km}-overhead.png`, { eye: { x: s.x, y: s.y + overheadM, z: s.z }, heading: s.heading, pitch: -1.5, fovDeg: 60 }, `${overheadM} m above km ${km}`, facts);
        if (process.env.TCR_AUDIT_VISTA === '1') {
          // Valley view: high above the road, looking ahead and down across the canyon.
          shoot(`km${km}-vista.png`, { eye: { x: s.x - Math.sin(s.heading) * 120, y: s.y + 140, z: s.z - Math.cos(s.heading) * 120 }, heading: s.heading, pitch: -.32, fovDeg: 75 }, `Valley view 140 m above km ${km}`, facts);
        }
        car.root.setEnabled(true);
        const sx = s.x + nx * (lane.outsideM + 14) - Math.sin(s.heading) * 30, sz = s.z + nz * (lane.outsideM + 14) - Math.cos(s.heading) * 30;
        // Stay above the source terrain where the roadside rises (a cut), as a person standing there would.
        const side = { x: sx, y: Math.max(s.y + 4, (terrain.sampleHeight(sx, sz) ?? -Infinity) + 2.5), z: sz };
        shoot(`km${km}-roadside.png`, { eye: side, heading: s.heading - .45, pitch: -.12, fovDeg: 60 }, `Roadside, km ${km} (trees within 9 m of the camera hidden)`, facts, 9);
      } finally { viewer.dispose(); }
    }
    writeFileSync(join(out, 'views.json'), JSON.stringify(shots, null, 2) + '\n');
    car.dispose(); world.dispose();
  } finally { vi.unstubAllGlobals(); restore(); scene.dispose(); engine.dispose(); }
}, 3_600_000);
