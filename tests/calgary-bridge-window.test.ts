import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import { LocalFrame } from '../src/world/geodesy';
import type { Geodetic } from '../src/world/geodesy';
import { WorldRoute } from '../src/world/route';
import type { RouteCoordinate } from '../src/world/route';
import { SurfaceSampler } from '../src/world/surface-sampler';

interface Ref { path: string; bytes: number; sha256: string; contentSha256?: string }
interface SurfaceTile {
  kind: string; schemaVersion: number; productionReady: boolean; roadSurfaceVerified: boolean;
  origin: Geodetic; surface: { kind: string; positions: number[]; indices: number[] };
  startChainage?: number; endChainage?: number;
}
interface SourceSection { startChainage: number; endChainage: number; structure: string; sourceId: string }
interface RoadWindow {
  kind: string; schemaVersion: number; productionReady: boolean; collisionReady: boolean; roadSurfaceVerified: boolean;
  startChainageMetres: number; seamChainageMetres: number; endChainageMetres: number;
  canonicalRouteSha256: string; gradeManifestSha256: string; terrainManifestSha256: string;
  roadSeamGapMetres: number; reversedOrDegenerateRoadTriangles: unknown[]; crossingContacts: unknown[];
  sourceSections: SourceSection[];
  profileInputs: Ref[]; terrainInputs: Ref[]; tiles: (Ref & { startChainage: number; endChainage: number })[];
  terrainComparison: { frameOrigin: Geodetic };
}
interface ProfileTile {
  kind: string; schemaVersion: number; productionReady: boolean; roadSurfaceVerified: boolean;
  sampleFields: string[]; samples: [number, number, number, number, number, number, string][];
}
const windowDir = process.env.TCR_CALGARY_ROAD_WINDOW;
const buildDir = process.env.TCR_CALGARY_WORLD_BUILD;
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const readArtifact = <T>(folder: string, ref: Ref, prefix: string): T => {
  expect(ref.sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(ref.path).toBe(`${prefix}-${ref.sha256}.json.gz`);
  const bytes = readFileSync(join(folder, ref.path));
  expect(bytes.length).toBe(ref.bytes);
  expect(digest(bytes)).toBe(ref.sha256);
  const raw = gunzipSync(bytes, {maxOutputLength: 16 * 1024 ** 2});
  if (ref.contentSha256 !== undefined) expect(digest(raw)).toBe(ref.contentSha256);
  return JSON.parse(raw.toString('utf8')) as T;
};

it.skipIf(!windowDir && !buildDir)('G03/G22 drives both approaches and the first Cypress east bridge on installed road meshes', async () => {
  if (!windowDir || !buildDir) throw new Error('Set both TCR_CALGARY_ROAD_WINDOW and TCR_CALGARY_WORLD_BUILD');
  const window = JSON.parse(readFileSync(join(windowDir, 'manifest.json'), 'utf8')) as RoadWindow;
  const {startChainageMetres: start, seamChainageMetres: seam, endChainageMetres: end} = window;
  expect([start, seam, end]).toEqual([10248, 10320, 10416]);
  expect(window).toMatchObject({kind: 'offline-estimated-road-mesh-window', schemaVersion: 1,
    productionReady: false, collisionReady: false, roadSurfaceVerified: false});
  expect(window.roadSeamGapMetres).toBeLessThanOrEqual(.002);
  expect(window.reversedOrDegenerateRoadTriangles).toEqual([]);
  expect(window.crossingContacts).toEqual([]);
  expect(window.sourceSections.map(row => row.structure)).toEqual(['None', 'Bridge', 'None']);
  const bridge = window.sourceSections[1]!;
  expect(bridge.sourceId).toBe('NRN_BC_14_0_ROADSEG:61c33abf8a1641b79d1430e9743d83d1:106707:0');
  expect(bridge.startChainage).toBeLessThan(seam);
  expect(bridge.endChainage).toBeGreaterThan(seam);

  const gradeDir = join(buildDir, 'first-release', 'estimated-grade');
  const terrainDir = join(buildDir, 'first-release', 'terrain');
  for (const [folder, hash] of [[gradeDir, window.gradeManifestSha256], [terrainDir, window.terrainManifestSha256]] as const) {
    const bytes = readFileSync(join(folder, 'manifest.json'));
    expect(digest(bytes)).toBe(hash);
    expect(JSON.parse(bytes.toString('utf8'))).toMatchObject({candidateContentSha256: window.canonicalRouteSha256, productionReady: false});
  }
  expect(window.profileInputs).toHaveLength(1);
  const grade = readArtifact<ProfileTile>(gradeDir, window.profileInputs[0]!, 'grade');
  expect(grade).toMatchObject({kind: 'offline-estimated-road-profile-tile', schemaVersion: 1,
    productionReady: false, roadSurfaceVerified: false, sampleFields: ['longitudeWGS84', 'latitudeWGS84',
      'canonicalChainageMetres', 'groundCGVD2013Metres', 'estimatedRoadCGVD2013Metres',
      'estimatedRoadWGS84EllipsoidalMetres', 'method']});
  const points: RouteCoordinate[] = grade.samples.filter(row => start - 16 <= row[2] && row[2] <= end + 16)
    .map(([lon, lat, chainage, , , height]) => {
      const section = window.sourceSections.find(row => row.startChainage <= chainage && chainage < row.endChainage);
      if (!section) throw new Error(`Missing fixture source section at ${chainage} m`);
      return {lon, lat, chainage, height, width: 9.2, sourceId: section.sourceId,
        structure: section.structure === 'Bridge' ? 'bridge' : 'road'};
    });
  expect(points[0]!.chainage).toBeLessThan(start);
  expect(points.at(-1)!.chainage).toBeGreaterThan(end);
  const route = new WorldRoute({schemaVersion: 1, id: 'calgary-bridge-window', title: 'Offline bridge fixture',
    fullRouteComplete: false, elevationStatus: 'Offline estimated grade', sourceIds: window.sourceSections.map(row => row.sourceId),
    origin: window.terrainComparison.frameOrigin, points});
  const reframe = (tile: SurfaceTile, kind: 'road' | 'terrain') => {
    expect(tile).toMatchObject({kind: kind === 'road' ? 'offline-estimated-road-mesh-tile' : 'offline-mrdem-ground-patch',
      schemaVersion: 1, productionReady: false, roadSurfaceVerified: false, surface: {kind}});
    const toRoute = new LocalFrame(tile.origin).transformTo(route.packageFrame);
    const positions = new Float32Array(tile.surface.positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      const p = toRoute.point({x: tile.surface.positions[i]!, y: tile.surface.positions[i + 1]!, z: tile.surface.positions[i + 2]!});
      positions.set([p.x, p.y, p.z], i);
    }
    return {positions, indices: Uint32Array.from(tile.surface.indices)};
  };
  expect(window.tiles.map(tile => [tile.startChainage, tile.endChainage])).toEqual([[start, seam], [seam, end]]);
  const roads = window.tiles.map(ref => {
    const tile = readArtifact<SurfaceTile>(windowDir, ref, 'road');
    expect([tile.startChainage, tile.endChainage]).toEqual([ref.startChainage, ref.endChainage]);
    return reframe(tile, 'road');
  });
  expect(window.terrainInputs.length).toBeGreaterThan(0);
  const ground = window.terrainInputs.map(ref => reframe(readArtifact<SurfaceTile>(terrainDir, ref, 'ground'), 'terrain'));
  const asphalt = new SurfaceSampler(roads), terrain = new SurfaceSampler(ground);
  const from = start + 12, finish = end - 12, spawn = route.sample(from);
  const def = getVehicleDefinition('atlas-v16');
  const spawnRoad = asphalt.sampleHeight(spawn.x, spawn.z);
  expect(spawnRoad).toBeDefined();
  const state = createVehicleState(def, {x: spawn.x, y: spawnRoad! + def.cogHeightM, z: spawn.z});
  state.heading = spawn.heading;
  const physics = await PhysicsWorld.create(null, null, state);
  try {
    for (const mesh of [...roads, ...ground]) physics.addSurface(mesh);
    let station = from, shifted = false, steps = 0, bridgeTicks = 0, minimumWheels = 4, minimumGapM = Infinity;
    let originShiftDriftM: number | null = null;
    const contactLoss: { firstM: number; lastM: number; ticks: number; minimumAtM: number; ungrounded: string[] }[] = [];
    let previousLossStep = -2;
    for (; steps < 120 * 60 && station < finish && !state.destroyed; steps++) {
      const control = routeFollowingControl(state, route, {progressM: station, laneOffsetM: 0, targetSpeedMps: 12, endM: end, grip: 1});
      physics.step(control.input);
      station = route.project(state.position.x, state.position.z, station, 100).chainage;
      if (station >= seam && !shifted) {
        const pose = {...state.position};
        physics.rebase({x: 32, y: 0, z: -32});
        originShiftDriftM = Math.hypot(state.position.x - pose.x, state.position.y - pose.y, state.position.z - pose.z);
        expect(originShiftDriftM).toBeLessThan(.001);
        shifted = true;
      }
      if (bridge.startChainage <= station && station <= bridge.endChainage) {
        const road = asphalt.sampleHeight(state.position.x, state.position.z);
        const native = terrain.sampleHeight(state.position.x, state.position.z);
        expect(road, `Missing road at ${station} m`).toBeDefined();
        expect(native, `Missing ground at ${station} m`).toBeDefined();
        expect(Math.abs(state.position.y - def.cogHeightM - road!)).toBeLessThan(.5);
        minimumGapM = Math.min(minimumGapM, road! - native!);
        const ungrounded = Object.entries(state.wheels).filter(([, wheel]) => !wheel.grounded).map(([id]) => id);
        minimumWheels = Math.min(minimumWheels, 4 - ungrounded.length);
        if (ungrounded.length) {
          if (previousLossStep !== steps - 1) contactLoss.push({firstM: station, lastM: station, ticks: 0, minimumAtM: station, ungrounded});
          const interval = contactLoss.at(-1)!;
          interval.lastM = station;
          interval.ticks++;
          if (ungrounded.length > interval.ungrounded.length) {
            interval.minimumAtM = station;
            interval.ungrounded = ungrounded;
          }
          previousLossStep = steps;
        }
        bridgeTicks++;
      }
    }
    console.info(JSON.stringify({from, to: station, seam, shifted, steps, bridgeTicks, minimumWheels, minimumGapM,
      originShiftDriftM, contactLoss, nativeGroundPatches: ground.length, separatelyInstalledRoadMeshes: roads.length}));
    expect(state.destroyed).toBe(false);
    expect(station).toBeGreaterThanOrEqual(finish);
    expect(shifted).toBe(true);
    expect(bridgeTicks).toBeGreaterThan(0);
    expect(minimumGapM).toBeGreaterThan(2);
    expect(minimumWheels).toBe(4);
  } finally { physics.dispose(); }
}, 30_000);
