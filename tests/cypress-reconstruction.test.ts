import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT } from '../src/vehicles';
import { loadWorld } from '../src/world/load-world';
import { parseNationalManifest } from '../src/world/national-data';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { SurfaceSampler } from '../src/world/surface-sampler';
import type { IndexedSurface } from '../src/world/surface-sampler';

const directory = process.env.TCR_CYPRESS_OUTPUT;
const east = process.env.TCR_CYPRESS_EAST === '1';
const cases = [
  {scenario: 'preview', root: directory, shift: 0, from: 7700},
  {scenario: 'fixture', root: directory, shift: 8224, from: 8},
  {scenario: 'fixture-bridge', root: process.env.TCR_CALGARY_BRIDGE_FIXTURE, shift: 10248, from: 12},
  {scenario: 'fixture-bridge-east', root: process.env.TCR_CALGARY_BRIDGE_EAST_FIXTURE, shift: 10248, from: 12},
  {scenario: 'fixture-bridge-approach', root: process.env.TCR_CALGARY_BRIDGE_APPROACH_FIXTURE, shift: 10200, from: 8},
  {scenario: 'fixture-bridge-west', root: process.env.TCR_CALGARY_BRIDGE_WEST_FIXTURE, shift: 9984, from: 8},
  {scenario: 'fixture-join', root: process.env.TCR_CYPRESS_TERRAIN_JOIN, shift: 9584, from: 8},
  {scenario: 'fixture-join-reverse', root: process.env.TCR_CYPRESS_TERRAIN_JOIN, shift: 9584, from: 1364},
] as const;

for (const {scenario, root: directory, shift, from} of cases) {
  it.skipIf(!directory)(`G03/G22 installs and traverses reconstructed Cypress tiles (${scenario})`, async () => {
    const bridgeEast = scenario === 'fixture-bridge-east';
    const bridgeWest = scenario === 'fixture-bridge-west';
    const bridgeApproach = scenario === 'fixture-bridge-approach' || bridgeWest;
    const joined = scenario === 'fixture-join' || scenario === 'fixture-join-reverse';
    const direction = scenario === 'fixture-join-reverse' ? -1 : 1;
    const root = join(directory!, joined ? 'fixture-join' : bridgeEast || bridgeApproach ? 'fixture-bridge' : scenario);
    const fetchFromFiles: typeof fetch = async input => {
      const url = new URL(String(input), 'http://test.invalid');
      if (url.origin !== 'http://test.invalid' || !/^\/world\/[a-z\d/-]+\.(json|bin)$/.test(url.pathname)) {
        return new Response(null, {status: 404});
      }
      return new Response(Uint8Array.from(readFileSync(join(root, url.pathname))));
    };
    const {route, manifest: worldManifest} = await loadWorld(fetchFromFiles);
    const manifestData = JSON.parse(readFileSync(join(root, 'world/stream-pilot/manifest.json'), 'utf8'));
    expect(manifestData.nationalChainageOffsetMetres ?? 0).toBe(shift);
    const descriptors = parseNationalManifest(manifestData).tiles;
    expect(descriptors).toHaveLength(2);
    const bridge = scenario === 'fixture-bridge' || bridgeEast || bridgeApproach || joined;
    const extended = east && scenario === 'preview';
    expect(route.length).toBe(joined ? 1376 : bridgeWest ? 976 : bridgeApproach ? 760 : bridgeEast ? 712 : bridge ? 168 : extended ? 10240 : scenario === 'preview' ? 8384 : 160);
    expect(descriptors[0]!.endChainage + shift).toBe(joined ? 10240 : bridge ? 10320 : extended ? 8384 : 8272);
    if (joined) expect(route.id).toBe('cypress-terrain-join-9584-fixture-v1'); else if (bridge) expect(route.id).toBe(bridgeApproach ? `cypress-lidar-bridge-approach-${shift}-fixture-v1` : bridgeEast ? 'cypress-lidar-bridge-east-fixture-v1' : 'cypress-lidar-bridge-fixture-v1');
    const road: IndexedSurface[] = [], terrain: IndexedSurface[] = [];
    const definition = getVehicleDefinition('atlas-v16');
    const start = route.sample(from);
    const vehicle = createVehicleState(definition, {
      x: start.x, y: start.y + ROAD_SURFACE_RISE_M + definition.cogHeightM, z: start.z,
    });
    vehicle.heading = start.heading + (direction < 0 ? Math.PI : 0);
    const physics = await PhysicsWorld.create(null, null, vehicle);
    const addSurface = vi.spyOn(physics, 'addSurface');
    let pilot: WorldStreamingPilot | undefined;
    vi.stubGlobal('fetch', fetchFromFiles);
    try {
      pilot = await WorldStreamingPilot.install(route, worldManifest.route.sha256, worldManifest.terrain!.sha256,
        physics, {
          useStreamedSurfaces: () => {},
          installStreamedSurface: (_id, kind, mesh) => {
            expect(addSurface.mock.calls.at(-1)![0]).toBe(mesh);
            (kind === 'road' ? road : terrain).push(mesh);
            return () => {};
          },
        }, new AbortController().signal);
      expect(pilot.diagnostics(from).ids).toEqual(descriptors.map(desc => desc.id));
      expect(road).toHaveLength(2);
      expect(terrain).toHaveLength(4);
      const roadSampler = new SurfaceSampler(road), terrainSampler = new SurfaceSampler(terrain);
      for (let station = joined ? 8 : Math.max(from, 7776 - shift); station < route.length - 8; station += 2) {
        const { x, z, heading, width } = route.sample(station);
        for (const offset of [-width / 2 + .3, 0, width / 2 - .3]) {
          const px = x + Math.cos(heading) * offset, pz = z - Math.sin(heading) * offset;
          const p = roadSampler.sample(px, pz);
          const g = terrainSampler.sample(px, pz);
          expect(p, `Missing asphalt at ${station + shift} m / ${offset} m`).toBeDefined();
          expect(g, `Missing ground at ${station + shift} m / ${offset} m`).toBeDefined();
          expect(g!.height, `Ground hides the road at ${station + shift} m / ${offset} m`).toBeLessThan(p!.height);
        }
      }
      physics.rebase({x: Math.round(start.x / 256) * 256, y: 0, z: Math.round(start.z / 256) * 256});
      let station: number = from, shifted = false, minWheels = 4, steps = 0;
      let bridgeTicks = 0, minimumBridgeGapM = Infinity, minimumEastWheels = 4;
      let minimumPreviewEndWheels = 4, previewEndTicks = 0;
      const finish = direction > 0 ? route.length - 12 : 8;
      let minimumJoinWheels = 4, joinTicks = 0;
      for (; steps < 120 * (extended || joined ? 240 : 120) && direction * (finish - station) > 0; steps++) {
        const { input } = routeFollowingControl(vehicle, route, {
          progressM: station, laneOffsetM: 0, direction, targetSpeedMps: bridge ? 12 : 16, endM: route.length, grip: 1,
        });
        physics.step(input);
        station = route.project(vehicle.position.x, vehicle.position.z, station, 100).chainage;
        if (!shifted && direction * (station - pilot.seamM) > 0) {
          const pose = {...vehicle.position};
          physics.rebase({x: 32, y: 0, z: -32});
          expect(Math.hypot(vehicle.position.x - pose.x, vehicle.position.y - pose.y,
            vehicle.position.z - pose.z)).toBeLessThan(.001);
          shifted = true;
        }
        if ((station >= 8264 - shift && station <= 8280 - shift) ||
            (extended && Math.abs(station - pilot.seamM) < 12)) {
          minWheels = Math.min(minWheels, Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length);
        }
        if (bridge && 10301.751482969219 <= station + shift && station + shift <= 10339.370565141284) {
          bridgeTicks++;
          minWheels = Math.min(minWheels, Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length);
          const {x, z} = vehicle.position;
          const asphalt = roadSampler.sampleHeight(x, z), ground = terrainSampler.sampleHeight(x, z);
          expect(asphalt).toBeDefined();
          expect(ground).toBeDefined();
          minimumBridgeGapM = Math.min(minimumBridgeGapM, asphalt! - ground!);
        }
        if (bridgeEast && station + shift >= 10416) {
          minimumEastWheels = Math.min(minimumEastWheels, Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length);
        }
        if (bridgeApproach && Math.abs(station + shift - 10240) < 8) {
          previewEndTicks++;
          minimumPreviewEndWheels = Math.min(minimumPreviewEndWheels, Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length);
        }
        if (joined && [9984, 10176, 10240].some(s => Math.abs(station + shift - s) < 8)) {
          joinTicks++;
          minimumJoinWheels = Math.min(minimumJoinWheels, Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length);
        }
        if (vehicle.destroyed) break;
      }
      console.info(JSON.stringify({scenario, direction, steps, from: from + shift, to: station + shift,
        simulatedSeconds: steps * VEHICLE_FIXED_DT, tileSeamM: pilot.seamM + shift, minWheels, shifted}));
      expect(vehicle.destroyed).toBe(false);
      expect(direction * (station - finish)).toBeGreaterThanOrEqual(0);
      expect(pilot.tileIdAt(station)).toBe(descriptors[direction > 0 ? 1 : 0]!.id);
      expect(shifted).toBe(true);
      expect(minWheels).toBeGreaterThanOrEqual(3);
      if (bridge) {
        console.info(JSON.stringify({bridgeTicks, minimumBridgeGapM}));
        expect(bridgeTicks).toBeGreaterThan(0);
        expect(minWheels).toBe(4);
        expect(minimumBridgeGapM).toBeGreaterThan(.1);
      }
      if (joined) {
        console.info(JSON.stringify({scenario, joinTicks, minimumJoinWheels, residentTileIds: pilot.diagnostics(station).ids}));
        expect(joinTicks).toBeGreaterThan(0);
        expect(minimumJoinWheels).toBe(4);
      }
      if (bridgeEast) {
        console.info(JSON.stringify({minimumEastWheels}));
        expect(minimumEastWheels).toBeGreaterThanOrEqual(3);
      }
      if (bridgeApproach) {
        console.info(JSON.stringify({ previewEndTicks, minimumPreviewEndWheels }));
        expect(previewEndTicks).toBeGreaterThan(0);
        expect(minimumPreviewEndWheels).toBe(4);
      }
    } finally {
      try { pilot?.dispose(); } finally { physics.dispose(); vi.unstubAllGlobals(); }
    }
  }, 30_000);
}
