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

const directory = process.env.TCR_CALGARY_HANDOFF_FIXTURE;

it.skipIf(!directory).each([false, true])('G03/G06/G22 bounds Cypress collision handoff (missing third tile: %s)', async missingThird => {
  const root = join(directory!, 'fixture-bridge-handoff');
  const manifest = parseNationalManifest(JSON.parse(readFileSync(join(root, 'world/stream-pilot/manifest.json'), 'utf8')));
  const { tiles } = manifest;
  expect(tiles).toHaveLength(3);
  const [west, middle, east] = [tiles[0]!, tiles[1]!, tiles[2]!];
  const fetched: string[] = [];
  const fetchFromFiles: typeof fetch = async input => {
    const url = new URL(String(input), 'http://test.invalid');
    if (url.origin !== 'http://test.invalid' || !/^\/world\/[a-z\d/-]+\.(json|bin)$/.test(url.pathname)) return new Response(null, { status: 404 });
    if (url.pathname.endsWith('.bin')) fetched.push(url.pathname.slice(1));
    if (missingThird && url.pathname === '/' + east.path) return new Response(null, { status: 404 });
    return new Response(Uint8Array.from(readFileSync(join(root, url.pathname))));
  };
  const {route, manifest: world} = await loadWorld(fetchFromFiles);
  expect(route.id).toBe('cypress-lidar-bridge-handoff-fixture-v1');
  expect(route.length).toBe(712);
  expect(route.fullRouteComplete).toBe(false);
  const from = 12, finish = route.length - 12, start = route.sample(from);
  const model = getVehicleDefinition('atlas-v16');
  const vehicle = createVehicleState(model, { x: start.x, y: start.y + ROAD_SURFACE_RISE_M + model.cogHeightM, z: start.z });
  vehicle.heading = start.heading;
  const physics = await PhysicsWorld.create(null, null, vehicle);
  const add = vi.spyOn(physics, 'addSurface'), remove = vi.spyOn(physics, 'removeSurface');
  const visuals = new Set<string>();
  const signal = new AbortController().signal;
  let pilot: WorldStreamingPilot | undefined;
  vi.stubGlobal('fetch', fetchFromFiles);
  try {
    const renderer: Parameters<typeof WorldStreamingPilot.install>[4] = {
      useStreamedSurfaces: () => {},
      installStreamedSurface: (id, kind, mesh) => {
        expect(add.mock.calls.at(-1)?.[0]).toBe(mesh);
        const key = `${id}:${kind}`;
        expect(visuals.has(key)).toBe(false);
        visuals.add(key);
        return () => { expect(visuals.delete(key)).toBe(true); };
      },
    };
    await expect(WorldStreamingPilot.install(route, world.route.sha256, world.terrain!.sha256,
      physics, renderer, signal)).rejects.toThrow('requires 2 tile descriptors in fixed mode');
    expect(add).not.toHaveBeenCalled();
    pilot = await WorldStreamingPilot.install(route, world.route.sha256, world.terrain!.sha256,
      physics, renderer, signal, undefined, 'handoff');
    expect(pilot.diagnostics(from).ids).toEqual([west.id]);
    expect(fetched).toEqual([west.path]);
    const transitions = [{ chainage: from, ids: [west.id] }];
    let station = from, steps = 0, shifted = false, blocked = false;
    let minimumWheels = 4, seamTicks = 0;
    let rebaseDriftM = 0;
    for (; steps < 120 * 120 && station < finish; steps++) {
      const demand = { chainage: station, velocityMps: vehicle.speedMps, latencySeconds: 1, brakingDecelerationMps2: 6 };
      const coverage = pilot.readiness(demand);
      const installed = pilot.diagnostics(station).ids;
      if (!coverage.ready || installed.some(id => !coverage.requiredTileIds.includes(id))) {
        const request = pilot.prepareCoverage(demand);
        if (missingThird && coverage.missingCollisionIds.includes(east.id)) {
          const previousPose = { ...vehicle.position };
          expect(coverage.ready).toBe(false);
          expect(station + vehicle.speedMps ** 2 / 12).toBeLessThan(east.startChainage);
          await expect(request).rejects.toThrow('National package unavailable (404)');
          expect(vehicle.position).toEqual(previousPose);
          expect(pilot.readiness(demand).missingCollisionIds).toEqual([east.id]);
          expect(pilot.readiness(demand).ready).toBe(false);
          expect(pilot.diagnostics(station).ids).toEqual([middle.id]);
          expect(visuals.size).toBe(3);
          blocked = true;
          break;
        }
        expect((await request).ready).toBe(true);
        transitions.push({chainage: station, ids: pilot.diagnostics(station).ids});
      }
      expect(visuals.size).toBeLessThanOrEqual(6);
      const {input} = routeFollowingControl(vehicle, route, {
        progressM: station, laneOffsetM: 0, targetSpeedMps: 12, endM: route.length, grip: 1,
      });
      physics.step(input);
      station = route.project(vehicle.position.x, vehicle.position.z, station, 100).chainage;
      if (!shifted && station > pilot.seamM) {
        const pose = {...vehicle.position};
        physics.rebase({x: 32, y: 0, z: -32});
        rebaseDriftM = Math.hypot(vehicle.position.x - pose.x, vehicle.position.y - pose.y, vehicle.position.z - pose.z);
        expect(rebaseDriftM).toBeLessThan(.001);
        expect(physics.origin).toEqual({x: 32, y: 0, z: -32});
        shifted = true;
      }
      if (Math.abs(station - middle.startChainage) < 8 || Math.abs(station - east.startChainage) < 8) {
        seamTicks++;
        minimumWheels = Math.min(minimumWheels, Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length);
      }
      if (vehicle.destroyed) break;
    }
    expect(fetched).toEqual(tiles.map(tile => tile.path));
    expect(shifted).toBe(true);
    expect(vehicle.destroyed).toBe(false);
    expect(seamTicks).toBeGreaterThan(0);
    expect(minimumWheels).toBe(4);
    expect(transitions.map(t => t.ids)).toEqual(missingThird ? [[west.id], [west.id, middle.id], [middle.id]] :
      [[west.id], [west.id, middle.id], [middle.id], [middle.id, east.id], [east.id]]);
    if (missingThird) {
      expect(blocked).toBe(true);
      expect(station).toBeLessThan(east.startChainage);
      expect(add).toHaveBeenCalledTimes(6);
      expect(remove).toHaveBeenCalledTimes(3);
    } else {
      expect(station).toBeGreaterThanOrEqual(finish);
      expect(pilot.tileIdAt(station)).toBe(east.id);
      expect(add).toHaveBeenCalledTimes(9);
      expect(remove).toHaveBeenCalledTimes(6);
    }
    console.info(JSON.stringify({missingThird, blocked, transitions, station, steps, simulatedSeconds: steps * VEHICLE_FIXED_DT, minimumWheels, seamTicks, shifted, rebaseDriftM}));
  } finally {
    try { pilot?.dispose(); } finally { physics.dispose(); vi.unstubAllGlobals(); }
  }
  expect(visuals.size).toBe(0);
  expect(remove.mock.calls.length).toBe(add.mock.calls.length);
}, 30_000);
