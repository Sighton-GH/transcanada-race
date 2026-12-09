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

const fixtures = [
  {label: 'Cypress', directory: process.env.TCR_CALGARY_HANDOFF_FIXTURE, folder: 'fixture-bridge-handoff',
    dataset: 'cypress-lidar-bridge-handoff-fixture-v1', offset: 10248, end: 10960, firstSeam: 10320, secondSeam: 10800.087028379352},
  {label: 'Calgary exposed', directory: process.env.TCR_CALGARY_EXPOSED_HANDOFF, folder: 'fixture-calgary-exposed',
    dataset: 'calgary-exposed-pilot-9ead26fe6713f0e6', offset: 482692.3076923077, end: 488461.53846153844,
    firstSeam: 484615.3846153846, secondSeam: 486538.46153846156},
];
const scenarios = ['complete', 'missing-east', 'parked-rival'] as const;

for (const fixture of fixtures) {
  it.skipIf(!fixture.directory).each(scenarios.map(scenario => ({fixture, label: fixture.label, scenario})))(
    'G03/G06/G09/G16/G22 bounds $label collision handoff ($scenario)', async ({fixture, scenario}) => {
  const missingThird = scenario === 'missing-east', parkedRival = scenario === 'parked-rival';
  const root = join(fixture.directory!, fixture.folder);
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
  expect(route.id).toBe(fixture.dataset);
  expect(route.length).toBe(fixture.end - fixture.offset);
  expect(middle.startChainage).toBeCloseTo(fixture.firstSeam - fixture.offset, 7);
  expect(east.startChainage).toBeCloseTo(fixture.secondSeam - fixture.offset, 7);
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
    if (scenario === 'complete') {
      const wrongRouteHash = '0'.repeat(64);
      expect(wrongRouteHash).not.toBe(world.route.sha256);
      await expect(WorldStreamingPilot.install(route, wrongRouteHash, world.terrain!.sha256,
        physics, renderer, signal, undefined, 'handoff')).rejects.toThrow('does not match this development route and terrain');
      expect(fetched).toEqual([]);
      expect(add).not.toHaveBeenCalled();
    }
    await expect(WorldStreamingPilot.install(route, world.route.sha256, world.terrain!.sha256,
      physics, renderer, signal)).rejects.toThrow('requires 2 tile descriptors in fixed mode');
    expect(add).not.toHaveBeenCalled();
    pilot = await WorldStreamingPilot.install(route, world.route.sha256, world.terrain!.sha256,
      physics, renderer, signal, undefined, 'handoff');
    expect(pilot.diagnostics(from).ids).toEqual([west.id]);
    expect(fetched).toEqual([west.path]);
    const rivalId = 'parked-rival';
    if (parkedRival) {
      const spawn = route.sample(6);
      const rival = createVehicleState(model, {x: spawn.x, y: spawn.y + ROAD_SURFACE_RISE_M + model.cogHeightM, z: spawn.z});
      rival.heading = spawn.heading;
      pilot.setOccupiedCollisionSpans([{startChainage: 0, endChainage: from}]);
      physics.addAgent(rivalId, rival);
      physics.setAgentInput(rivalId, {throttle: 0, brake: 1, steer: 0});
    }
    let lastRequiredKey = west.id;
    let rivalHeld = false;
    const transitions = [{ chainage: from, ids: [west.id] }];
    let station = from, steps = 0, shifted = false, blocked = false;
    let minimumWheels = 4, maximumResidentTiles = 0;
    const seamTicks = [0, 0];
    let rebaseDriftM = 0;
    const maxSteps = 120 * (fixture.label === 'Cypress' ? 120 : 60 + Math.ceil(route.length / 9));
    for (; steps < maxSteps && station < finish; steps++) {
      const demand = { chainage: station, velocityMps: vehicle.speedMps, latencySeconds: 1, brakingDecelerationMps2: 6 };
      const coverage = pilot.readiness(demand);
      const requiredKey = coverage.requiredTileIds.join(':');
      if (!coverage.ready || requiredKey !== lastRequiredKey) {
        if (parkedRival && !rivalHeld && coverage.missingCollisionIds.includes(east.id)) {
          const actor = physics.getAgent(rivalId)!;
          expect(Object.values(actor.state.wheels).filter(wheel => wheel.grounded)).toHaveLength(4);
          const actorProgress = route.project(actor.state.position.x, actor.state.position.z, 6, 100).chainage;
          expect(actorProgress).toBeLessThan(from);
          const pose = {...actor.state.position};
          await expect(pilot.prepareCoverage(demand)).rejects.toThrow(/pinned national coverage/i);
          expect(pilot.readiness(demand).ready).toBe(false);
          expect(pilot.diagnostics(station).ids).toEqual([west.id, middle.id]);
          expect(visuals.size).toBe(6);
          expect(remove).not.toHaveBeenCalled();
          expect(fetched).toEqual([west.path, middle.path]);
          expect(physics.getAgent(rivalId)?.state.position).toEqual(pose);
          expect(physics.removeAgent(rivalId)).not.toBeNull();
          pilot.setOccupiedCollisionSpans([]);
          rivalHeld = true;
        }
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
        lastRequiredKey = requiredKey;
        const ids = pilot.diagnostics(station).ids;
        if (ids.join(':') !== transitions.at(-1)!.ids.join(':')) transitions.push({chainage: station, ids});
      }
      expect(visuals.size).toBeLessThanOrEqual(6);
      maximumResidentTiles = Math.max(maximumResidentTiles, pilot.diagnostics(station).ids.length);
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
      for (const [index, seam] of [middle.startChainage, east.startChainage].entries()) {
        if (Math.abs(station - seam) >= 8) continue;
        seamTicks[index]!++;
        minimumWheels = Math.min(minimumWheels, Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length);
      }
      if (vehicle.destroyed) break;
    }
    console.info(JSON.stringify({fixture: fixture.label, scenario, missingThird, rivalHeld, blocked, transitions, station,
      canonicalStationM: station + fixture.offset, steps, simulatedSeconds: steps * VEHICLE_FIXED_DT, minimumWheels,
      maximumResidentTiles, seamTicks, shifted, rebaseDriftM}));
    expect(fetched).toEqual(tiles.map(tile => tile.path));
    expect(shifted).toBe(true);
    expect(vehicle.destroyed).toBe(false);
    expect(maximumResidentTiles).toBe(2);
    expect(seamTicks[0]).toBeGreaterThan(0);
    if (missingThird) expect(seamTicks[1]).toBe(0);
    else expect(seamTicks[1]).toBeGreaterThan(0);
    expect(minimumWheels).toBe(4);
    expect(transitions.map(t => t.ids)).toEqual(parkedRival ? [[west.id], [west.id, middle.id], [middle.id, east.id], [east.id]] :
      missingThird ? [[west.id], [west.id, middle.id], [middle.id]] :
      [[west.id], [west.id, middle.id], [middle.id], [middle.id, east.id], [east.id]]);
    expect(rivalHeld).toBe(parkedRival);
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
  } finally {
    try { if (parkedRival) physics.removeAgent('parked-rival'); pilot?.dispose(); } finally { physics.dispose(); vi.unstubAllGlobals(); }
  }
  expect(visuals.size).toBe(0);
  expect(remove.mock.calls.length).toBe(add.mock.calls.length);
  }, 30_000);
}
