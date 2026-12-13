/**
 * Development-only pictures of a car driven into a roadside tree (opt-in).
 *
 * Streams the Hope tiles around a chainage with the real installer and Rapier, picks a solid
 * tree beside the road on fairly level ground, sets the car on the verge 30 m before it at
 * 60 km/h heading at the trunk, and drives into it twice: once with the trunk colliders the
 * game now has, once with them removed (as before: the car passed through). Saves software
 * rendered chase views (tests/support/scene-raster.ts; geometry check, not GPU evidence).
 *
 *   TCR_TREE_CRASH=assets/geodata/hope-drive/world TCR_TREE_CRASH_OUT=artifacts/temp/tree-crash \
 *   [TCR_TREE_CRASH_CHAINAGES=140000] npx vitest run tests/tree-crash-snapshots.test.ts --silent=false
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { PhysicsWorld } from '../src/app/physics-world';
import type { SolidTrunk } from '../src/app/tree-colliders';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createCarVisual } from '../src/render/car';
import { QUALITY } from '../src/render/quality';
import { createVehicleState, getVehicleDefinition, IDLE_INPUT, VEHICLE_FIXED_DT, type VehicleState } from '../src/vehicles';
import { loadWorld } from '../src/world/load-world';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { nullScene, nullWorld } from './support/null-scene';
import { chaseCamera, encodePng, prepareCardTextures, rasterScene, type RasterImage } from './support/scene-raster';

const folder = process.env.TCR_TREE_CRASH;
const out = process.env.TCR_TREE_CRASH_OUT ?? 'artifacts/temp/tree-crash';
const chainages = (process.env.TCR_TREE_CRASH_CHAINAGES ?? '140000').split(',').map(Number).filter(Number.isFinite);
const SKIP = /sky|dome|helper|probe/i;
const RUN_UP_M = 30, SPEED_MPS = 60 / 3.6;

function sideBySide(a: RasterImage, b: RasterImage): Pick<RasterImage, 'width' | 'height' | 'rgb'> {
  const gap = 6, width = a.width + gap + b.width, height = Math.max(a.height, b.height), rgb = new Uint8Array(width * height * 3).fill(255);
  for (let y = 0; y < height; y++) {
    if (y < a.height) rgb.set(a.rgb.subarray(y * a.width * 3, (y + 1) * a.width * 3), y * width * 3);
    if (y < b.height) rgb.set(b.rgb.subarray(y * b.width * 3, (y + 1) * b.width * 3), (y * width + a.width + gap) * 3);
  }
  return { width, height, rgb };
}

it.skipIf(!folder)('pictures a car driven into a roadside tree', async () => {
  mkdirSync(out, { recursive: true });
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder!, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { engine, scene, restore } = nullScene();
  const report: unknown[] = [];
  try {
    const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, folder!.includes('hope-drive') ? 'hope-preview' : undefined);
    const world = nullWorld(scene, route, terrain, QUALITY.High, 'streamed');
    await prepareCardTextures(scene);
    const model = getVehicleDefinition('atlas-v16');
    const car = createCarVisual(scene, model, true);
    const grounds = new Map<string, { sampler: SurfaceSampler; anchor: { x: number; y: number; z: number } }>();
    const surfaces = {
      useStreamedSurfaces: world.useStreamedSurfaces,
      installStreamedSurface(id: string, kind: Parameters<typeof world.installStreamedSurface>[1], mesh: Parameters<typeof world.installStreamedSurface>[2], uvs: Parameters<typeof world.installStreamedSurface>[3], anchor: Parameters<typeof world.installStreamedSurface>[4]) {
        const release = world.installStreamedSurface(id, kind, mesh, uvs, anchor), key = `${id}/${kind}`;
        if (kind === 'terrain' || kind === 'shoulder' || kind === 'road') grounds.set(key, { sampler: new SurfaceSampler([mesh], 32), anchor: { x: anchor?.x ?? 0, y: anchor?.y ?? 0, z: anchor?.z ?? 0 } });
        return () => { release(); grounds.delete(key); };
      },
    };
    const ground = (x: number, z: number) => {
      let best: number | undefined;
      for (const g of grounds.values()) { const y = g.sampler.sampleHeight(x - g.anchor.x, z - g.anchor.z); if (y !== undefined) best = Math.max(best ?? -Infinity, y + g.anchor.y); }
      return best;
    };
    const start = route.sample(0);
    const vehicle = createVehicleState(model, { x: start.x, y: start.y + 1, z: start.z });
    const physics = await PhysicsWorld.create(null, null, vehicle);
    const trunks = new Map<string, readonly SolidTrunk[]>();
    const field = physics.trees, addTile = field.addTile.bind(field);
    field.addTile = (id, list) => { trunks.set(id, list); addTile(id, list); };
    const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, surfaces, new AbortController().signal, undefined, 'handoff', chapterIndex, { waterLevelLocal: terrain.waterLevelLocal });
    try {
      for (const chainage of chainages) {
        const s = route.sample(chainage);
        physics.rebase({ x: Math.round((s.x - physics.origin.x) / 256) * 256, y: 0, z: Math.round((s.z - physics.origin.z) / 256) * 256 });
        pilot.resetCoverage();
        expect((await pilot.prepareCoverage({ chainage, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6 })).ready).toBe(true);
        // A right-side tree close to the road whose run-up line along the road is fairly level.
        let pick: { trunk: SolidTrunk; from: { x: number; y: number; z: number }; heading: number } | undefined;
        for (const trunk of [...trunks.values()].flat().sort((a, b) => Math.abs(route.project(a.x, a.z, chainage, 2000).chainage - chainage) - Math.abs(route.project(b.x, b.z, chainage, 2000).chainage - chainage))) {
          const p = route.project(trunk.x, trunk.z, chainage, 2000);
          if (p.lateral < 0 || p.lateral > p.sample.width / 2 + 22 || trunk.radiusM < .3) continue;
          const back = route.sample(p.chainage - RUN_UP_M), nx = Math.cos(back.heading), nz = -Math.sin(back.heading);
          const from = { x: back.x + nx * p.lateral, z: back.z + nz * p.lateral };
          const heading = Math.atan2(trunk.x - from.x, trunk.z - from.z);
          let level = true, last: number | undefined;
          for (let d = 0; d <= RUN_UP_M; d += 2) {
            const y = ground(from.x + Math.sin(heading) * d, from.z + Math.cos(heading) * d);
            if (y === undefined || (last !== undefined && Math.abs(y - last) > .5)) { level = false; break; }
            last = y;
          }
          // Nothing else solid in the way.
          const blocked = [...trunks.values()].flat().some(t => t !== trunk && Math.abs((t.x - from.x) * Math.cos(heading) - (t.z - from.z) * Math.sin(heading)) < 1.6 && (t.x - from.x) * Math.sin(heading) + (t.z - from.z) * Math.cos(heading) > 0 && Math.hypot(t.x - from.x, t.z - from.z) < RUN_UP_M);
          const y0 = ground(from.x, from.z);
          if (!level || blocked || y0 === undefined || Math.abs(y0 - trunk.y) > 1) continue;
          pick = { trunk, from: { ...from, y: y0 }, heading };
          break;
        }
        expect(pick).toBeDefined();
        const { trunk, from, heading } = pick!;
        const images: RasterImage[] = [], sideImages: RasterImage[] = [];
        for (const solid of [false, true]) {
          if (!solid) for (const id of trunks.keys()) physics.trees.removeTile(id);
          else { for (const [id, list] of trunks) addTile(id, list); }
          const state: VehicleState = createVehicleState(model, { x: from.x, y: from.y + model.cogHeightM + .35, z: from.z });
          state.heading = heading; state.speedMps = SPEED_MPS;
          physics.setVehicle(state);
          const impacts = physics.impactCount;
          let hitS: number | null = null, minGap = Infinity;
          for (let n = 0; n < 4 / VEHICLE_FIXED_DT; n++) {
            const st = physics.state;
            physics.step(physics.impactCount > impacts ? IDLE_INPUT : { throttle: Math.min(1, Math.max(0, .4 * (SPEED_MPS - st.speedMps))), brake: 0, steer: 0 });
            minGap = Math.min(minGap, Math.hypot(st.position.x - trunk.x, st.position.z - trunk.z));
            if (hitS === null && physics.impactCount > impacts) hitS = n * VEHICLE_FIXED_DT;
            if (hitS !== null && n * VEHICLE_FIXED_DT > hitS + 1) break;
            if (hitS === null && !solid && Math.hypot(st.position.x - trunk.x, st.position.z - trunk.z) < .3) break;
          }
          const st = physics.state;
          car.root.position.set(st.position.x, st.position.y, st.position.z);
          const r = st.rotation;
          car.root.rotationQuaternion = r ? new Quaternion(r.x, r.y, r.z, r.w) : Quaternion.FromEulerAngles(0, st.heading, 0);
          car.update(st, false);
          const camera = chaseCamera(st.position, heading, 9.5, 2.6, -.1);
          world.update(0, 0, 'summer', { x: camera.eye.x, z: camera.eye.z });
          const image = rasterScene(scene, camera, { skip: SKIP });
          images.push(image);
          // From beside the car (to the right, slightly behind), looking across at the nose and the trunk.
          const rx = Math.cos(heading), rz = -Math.sin(heading), fx = Math.sin(heading), fz = Math.cos(heading);
          const side = { eye: { x: st.position.x + rx * 7 - fx * 1.5, y: st.position.y + 1.4, z: st.position.z + rz * 7 - fz * 1.5 }, heading: heading - Math.PI / 2 + .35, pitch: -.08, fovDeg: 62 };
          const sideImage = rasterScene(scene, side, { skip: SKIP });
          sideImages.push(sideImage);
          writeFileSync(join(out, `km${(chainage / 1000).toFixed(1)}-${solid ? 'solid' : 'no-collider'}-side.png`), encodePng(sideImage));
          const facts = { chainage, solid, tree: { x: +trunk.x.toFixed(1), z: +trunk.z.toFixed(1), radiusM: +trunk.radiusM.toFixed(2), species: trunk.speciesIndex },
            hitAtS: hitS, impact: physics.impactCount > impacts ? { deltaVMps: +physics.lastImpact!.deltaVMps.toFixed(1), side: physics.lastImpact!.side, tree: !!physics.lastImpact!.tree } : null,
            closestCentreToTrunkM: +minGap.toFixed(2), speedKmh: Math.round(Math.hypot(st.speedMps, st.lateralSpeedMps) * 3.6), structuralDamage: +st.damage.structure.toFixed(3), destroyed: st.destroyed,
            treeColliders: physics.trees.stats };
          report.push(facts);
          process.stderr.write(`${JSON.stringify(facts)}\n`);
          writeFileSync(join(out, `km${(chainage / 1000).toFixed(1)}-${solid ? 'solid' : 'no-collider'}-chase.png`), encodePng(image));
          if (solid) expect(physics.impactCount).toBeGreaterThan(impacts);
        }
        writeFileSync(join(out, `km${(chainage / 1000).toFixed(1)}-no-collider-vs-solid.png`), encodePng(sideBySide(images[0]!, images[1]!)));
        writeFileSync(join(out, `km${(chainage / 1000).toFixed(1)}-no-collider-vs-solid-side.png`), encodePng(sideBySide(sideImages[0]!, sideImages[1]!)));
      }
    } finally { pilot.dispose(); physics.dispose(); }
    writeFileSync(join(out, 'tree-crash.json'), JSON.stringify(report, null, 1) + '\n');
    car.dispose(); world.dispose();
  } finally { vi.unstubAllGlobals(); restore(); scene.dispose(); engine.dispose(); }
}, 1_800_000);
