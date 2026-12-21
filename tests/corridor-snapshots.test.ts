/**
 * Development-only corridor snapshots (opt-in).
 *
 * Builds the real game scene on the Babylon NullEngine, streams the Hope tiles
 * through WorldStreamingPilot, drives the player car with Rapier and saves
 * software-rendered pictures plus measurements. Use it to look at road, shoulder,
 * lane and terrain changes on machines without WebGL. It is a geometry check, not
 * GPU or visual-quality evidence; see tests/support/scene-raster.ts.
 *
 *   TCR_CORRIDOR_SNAPSHOTS=assets/geodata/hope-drive/world \
 *   TCR_CORRIDOR_OUT=artifacts/temp/corridor-snapshots \
 *   [TCR_CORRIDOR_CHAINAGES=1000,30000,45500] \
 *   npx vitest run tests/corridor-snapshots.test.ts --silent=false
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createCarVisual, type CarVisual } from '../src/render/car';
import { QUALITY } from '../src/render/quality';
import { createVehicleState, getVehicleDefinition, steeringAssistFactor, VEHICLE_FIXED_DT, type VehicleState } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { loadWorld } from '../src/world/load-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { nullScene, nullWorld } from './support/null-scene';
import { chaseCamera, encodePng, prepareCardTextures, rasterScene, tagCounts, type RasterCamera } from './support/scene-raster';

const folder = process.env.TCR_CORRIDOR_SNAPSHOTS;
const out = process.env.TCR_CORRIDOR_OUT ?? 'artifacts/temp/corridor-snapshots';
const overheadM = Number(process.env.TCR_CORRIDOR_OVERHEAD_M ?? 120);
const chainages = (process.env.TCR_CORRIDOR_CHAINAGES ?? '1200,24600,31000,45500,60000,90000,130000,165000').split(',').map(Number).filter(Number.isFinite);
const SKIP = /sky|dome|helper|probe/i, UNDERSIDE = /^(source-backed-road|streamed-road|road-marking)/;
const TAGS: Array<[string, RegExp]> = [['road', /^(source-backed-road|streamed-road)/], ['shoulder', /^(road-shoulders|streamed-shoulder)/], ['barrier', /^streamed-barrier/], ['rail', /^streamed-rail/], ['structure', /^streamed-structure/], ['building', /^streamed-(building|roof)/], ['water', /^streamed-water/], ['marking', /^road-marking/], ['terrain', /^(source-terrain|streamed-terrain)/], ['tree', /tree|trunk|forest|conifer/i], ['car', /./]];

interface Shot { file: string; caption: string; data: Record<string, unknown> }

it.skipIf(!folder)('saves corridor snapshots of the streamed Hope drive', async () => {
  mkdirSync(out, { recursive: true });
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder!, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { engine, scene, restore } = nullScene();
  const shots: Shot[] = [];
  try {
    const { route, manifest, terrain, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
    const world = nullWorld(scene, route, terrain, QUALITY.High, 'streamed');
    // Draw foliage cards with the textures the game paints (alpha-tested), not as flat triangles.
    await prepareCardTextures(scene);
    const model = getVehicleDefinition('atlas-v16');
    const car = createCarVisual(scene, model, true);
    const live = new Set<string>();
    const roads = new Map<string, { sampler: SurfaceSampler; anchor: { x: number; y: number; z: number } }>();
    const surfaces = {
      useStreamedSurfaces: world.useStreamedSurfaces,
      installStreamedSurface(id: string, kind: Parameters<typeof world.installStreamedSurface>[1], mesh: Parameters<typeof world.installStreamedSurface>[2], uvs: Parameters<typeof world.installStreamedSurface>[3], anchor: Parameters<typeof world.installStreamedSurface>[4]) {
        const release = world.installStreamedSurface(id, kind, mesh, uvs, anchor), key = `${id}/${kind}`;
        live.add(key);
        if (kind === 'road') roads.set(id, { sampler: new SurfaceSampler([mesh]), anchor: { x: anchor?.x ?? 0, y: anchor?.y ?? 0, z: anchor?.z ?? 0 } });
        return () => { release(); live.delete(key); if (kind === 'road') roads.delete(id); };
      },
    };
    const shoot = (file: string, camera: RasterCamera, caption: string, data: Record<string, unknown> = {}) => {
      // Select the trees around the camera, as the game does each frame around the car.
      world.update(0, 0, 'summer', { x: camera.eye.x, z: camera.eye.z });
      const image = rasterScene(scene, camera, { skip: SKIP, undersideCheck: UNDERSIDE, tags: TAGS });
      writeFileSync(join(out, file), encodePng(image));
      const shot = { file, caption, data: { ...data, trees: world.treeCount, undersidePixels: image.undersidePixels, pixels: tagCounts(image) } };
      shots.push(shot);
      process.stderr.write(`${file}: ${caption} ${JSON.stringify(shot.data)}\n`);
      return shot;
    };
    const pose = (visual: CarVisual, state: VehicleState) => {
      visual.root.position.set(state.position.x, state.position.y, state.position.z);
      const r = state.rotation;
      visual.root.rotationQuaternion = r ? new Quaternion(r.x, r.y, r.z, r.w) : Quaternion.FromEulerAngles(0, state.heading, 0);
      visual.update(state, false);
    };
    const driverCamera = (visual: CarVisual, heading: number): RasterCamera => {
      const eye = Vector3.TransformCoordinates(visual.cockpitEye, visual.root.computeWorldMatrix(true));
      return { eye: { x: eye.x, y: eye.y, z: eye.z }, heading, pitch: -.04, fovDeg: 70 };
    };

    // 1. Physical drive near Horseshoe Bay: lane, paved shoulder, gravel, off the road, back.
    const start = route.sample(0), c0 = crossSection(start.width);
    const vehicle = createVehicleState(model, { x: start.x + Math.cos(start.heading) * c0.laneCentresM[0]!, y: start.y + ROAD_SURFACE_RISE_M + model.cogHeightM + .05, z: start.z - Math.sin(start.heading) * c0.laneCentresM[0]! });
    vehicle.heading = start.heading;
    const physics = await PhysicsWorld.create(null, null, vehicle);
    const pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, surfaces, new AbortController().signal, undefined, 'handoff', chapterIndex, { waterLevelLocal: -1e6 });
    try {
      const roadHeight = (x: number, z: number) => {
        let best: number | undefined;
        for (const r of roads.values()) { const y = r.sampler.sampleHeight(x - r.anchor.x, z - r.anchor.z); if (y !== undefined) best = Math.max(best ?? -Infinity, y + r.anchor.y); }
        return best;
      };
      const drive = drivePhases(route, physics, model, roadHeight);
      const phases: Array<[string, (c: ReturnType<typeof crossSection>) => number, number]> = [
        ['right-lane', c => c.laneCentresM[0]!, 6],
        ['paved-shoulder', c => c.pavedRightM - 1.4, 7],
        ['right-wheels-on-gravel', c => c.vergeRightM - model.widthM / 2 - .3, 4],
        ['off-the-road', c => c.vergeRightM + 4.5, 3],
        ['back-on-the-road', c => c.laneCentresM[0]!, 7],
      ];
      let n = 1;
      for (const [name, target, seconds] of phases) {
        const result = drive(target, seconds);
        pose(car, physics.state);
        shoot(`${String(n++).padStart(2, '0')}-drive-${name}.png`, chaseCamera(physics.state.position, physics.state.heading),
          `Chase view, ${name.replace(/-/g, ' ')}`, result);
      }
    } finally { pilot.dispose(); physics.dispose(); }

    // 2. Static views along the route, streamed without collision.
    const noCollision = { addSurface: () => ({}), removeSurface: () => {} } as unknown as Parameters<typeof WorldStreamingPilot.install>[3];
    for (const chainage of chainages.filter(v => v > 0 && v < route.length - 50).sort((a, b) => a - b)) {
      const viewer = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, noCollision, surfaces, new AbortController().signal, undefined, 'handoff', chapterIndex, { waterLevelLocal: -1e6 });
      try {
        // Drop the start-up tiles at km 0 first: a far jump plus them can exceed the tile budget.
        viewer.resetCoverage();
        const ready = await viewer.prepareCoverage({ chainage, velocityMps: 30, latencySeconds: 4, brakingDecelerationMps2: 6 });
        expect(ready.ready).toBe(true);
        world.update(0, 0, 'summer', route.sample(chainage));
        const s = route.sample(chainage), c = crossSection(s.width), nx = Math.cos(s.heading), nz = -Math.sin(s.heading);
        const lane = c.laneCentresM[0]!;
        const state = { ...vehicle, position: { x: s.x + nx * lane, y: s.y + ROAD_SURFACE_RISE_M + model.cogHeightM, z: s.z + nz * lane }, heading: s.heading, rotation: undefined } as VehicleState;
        pose(car, state);
        // Road surface height minus route height at the lane centres for ±60 m: the paint is
        // laid at route height, so a positive value means the lines are buried under the road.
        let roadAboveRouteMinM = Infinity, roadAboveRouteMaxM = -Infinity;
        for (let d = -60; d <= 60; d += 2) {
          const q = route.sample(chainage + d), cq = crossSection(q.width);
          for (const offset of cq.laneCentresM) {
            const x = q.x + Math.cos(q.heading) * offset, z = q.z - Math.sin(q.heading) * offset;
            let best: number | undefined;
            for (const r of roads.values()) { const y = r.sampler.sampleHeight(x - r.anchor.x, z - r.anchor.z); if (y !== undefined) best = Math.max(best ?? -Infinity, y + r.anchor.y); }
            if (best === undefined) continue;
            roadAboveRouteMinM = Math.min(roadAboveRouteMinM, best - q.y); roadAboveRouteMaxM = Math.max(roadAboveRouteMaxM, best - q.y);
          }
        }
        const km = (chainage / 1000).toFixed(1), facts = { chainage, lanes: c.lanes, widthM: +s.width.toFixed(2), structure: s.structure ?? 'none', tiles: live.size, roadAboveRouteMinM: +roadAboveRouteMinM.toFixed(3), roadAboveRouteMaxM: +roadAboveRouteMaxM.toFixed(3) };
        shoot(`km${km.padStart(5, '0')}-chase.png`, chaseCamera(state.position, s.heading), `Chase view at km ${km}`, facts);
        // The cockpit shell is drawn two-sided here, so hide the car for the driver's-eye view.
        const eye = driverCamera(car, s.heading);
        car.root.setEnabled(false);
        shoot(`km${km.padStart(5, '0')}-driver.png`, eye, `Driver's eye at km ${km} (car hidden)`, facts);
        // Straight down from 120 m: shows the line of the road, kinks and width steps.
        shoot(`km${km.padStart(5, '0')}-overhead.png`, { eye: { x: s.x, y: s.y + overheadM, z: s.z }, heading: s.heading, pitch: -1.5, fovDeg: 60 }, `From ${overheadM} m above km ${km}`, facts);
        car.root.setEnabled(true);
        const side = { x: s.x + nx * (c.vergeRightM + 14) - Math.sin(s.heading) * 30, y: s.y + 4, z: s.z + nz * (c.vergeRightM + 14) - Math.cos(s.heading) * 30 };
        shoot(`km${km.padStart(5, '0')}-roadside.png`, { eye: side, heading: s.heading - .45, pitch: -.12, fovDeg: 60 }, `From the roadside at km ${km}`, facts);
      } finally { viewer.dispose(); }
    }
    writeFileSync(join(out, 'snapshots.json'), JSON.stringify(shots, null, 2) + '\n');
    writeFileSync(join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Corridor snapshots</title><style>body{font:14px system-ui;margin:24px}figure{display:inline-block;margin:8px;width:640px;vertical-align:top}img{width:640px}figcaption{white-space:pre-wrap}</style><p>Software render of the game's NullEngine scene. Geometry check only: no shaders, textures or shadows.</p>${shots.map(s => `<figure><img src="${s.file}"><figcaption><b>${s.caption}</b>\n${JSON.stringify(s.data)}</figcaption></figure>`).join('')}`);
    car.dispose(); world.dispose();
  } finally { vi.unstubAllGlobals(); restore(); scene.dispose(); engine.dispose(); }
}, 1_800_000);

/** Pure-pursuit driver used for the snapshot drive; returns what happened in each phase. */
function drivePhases(route: WorldRoute, physics: PhysicsWorld, def: ReturnType<typeof getVehicleDefinition>, roadHeight: (x: number, z: number) => number | undefined) {
  return (target: (c: ReturnType<typeof crossSection>) => number, seconds: number) => {
    let deepestUnderRoad = -Infinity, minGrounded = 4, maxLateral = -Infinity;
    for (let n = 0; n < Math.round(seconds / VEHICLE_FIXED_DT); n++) {
      const st = physics.state, p = route.project(st.position.x, st.position.z, undefined, 0);
      const next = route.sample(p.chainage + 16), lane = target(crossSection(next.width));
      const dx = next.x + Math.cos(next.heading) * lane - st.position.x, dz = next.z - Math.sin(next.heading) * lane - st.position.z;
      const right = dx * Math.cos(st.heading) - dz * Math.sin(st.heading);
      const curvature = 2 * right / Math.max(4, dx * dx + dz * dz);
      const assist = st.assists.steering ? steeringAssistFactor(st.speedMps) : 1;
      const steer = Math.max(-1, Math.min(1, Math.atan(def.wheelbaseM * curvature) / (def.maxSteerRad * assist)));
      physics.step({ throttle: st.speedMps < 20 ? .5 : 0, brake: 0, steer });
      const c = crossSection(p.sample.width);
      // Wherever there is road directly above or below the car, the car's floor must not be under it.
      const road = roadHeight(st.position.x, st.position.z);
      if (road !== undefined) deepestUnderRoad = Math.max(deepestUnderRoad, road - (st.position.y - def.cogHeightM));
      minGrounded = Math.min(minGrounded, Object.values(st.wheels).filter(w => w.grounded).length);
      maxLateral = Math.max(maxLateral, p.lateral - c.rightEdgeM);
    }
    const st = physics.state, p = route.project(st.position.x, st.position.z, undefined, 0), c = crossSection(p.sample.width);
    return {
      chainage: +p.chainage.toFixed(1), pastWhiteLineM: +(p.lateral - c.rightEdgeM).toFixed(2), furthestPastWhiteLineM: +maxLateral.toFixed(2),
      kmh: Math.round(st.speedMps * 3.6), grounded: Object.values(st.wheels).filter(w => w.grounded).length, minGrounded,
      floorBelowRoadSurfaceMaxM: Number.isFinite(deepestUnderRoad) ? +deepestUnderRoad.toFixed(2) : null, impacts: physics.impactCount,
      structuralDamage: +st.damage.structure.toFixed(3), destroyed: st.destroyed,
    };
  };
}
