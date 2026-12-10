import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT } from '../src/vehicles';
import { loadWorld } from '../src/world/load-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { SurfaceSampler, type IndexedSurface } from '../src/world/surface-sampler';

const directory = process.env.TCR_HOPE_BRIDGE_PILOT;
const startM = 12824.261580032246, endM = 12977.118273909557;
const deck = [12866.687986903438, 12934.691867038364] as const;

it.skipIf(!directory).each([1, -1] as const)('G02/G03/G06/G19/G22 crosses the isolated Hope bridge (%s)', async direction => {
  const root = join(directory!, 'fixture-hope-bridge');
  const fetchFromFiles: typeof fetch = async input => {
    const url = new URL(String(input), 'http://test.invalid');
    if (url.origin !== 'http://test.invalid' || !/^\/world\/[a-z\d/-]+\.(json|bin)$/.test(url.pathname)) {
      return new Response(null, {status: 404});
    }
    return new Response(Uint8Array.from(readFileSync(join(root, url.pathname))));
  };
  const {route, manifest} = await loadWorld(fetchFromFiles);
  expect(route.data.nationalChainageOffsetMetres).toBe(startM);
  expect(route.length).toBe(endM - startM);
  expect(route.fullRouteComplete).toBe(false);
  const start = route.sample(direction > 0 ? 8 : route.length - 8);
  const definition = getVehicleDefinition('atlas-v16');
  const vehicle = createVehicleState(definition, {x: start.x, y: start.y + ROAD_SURFACE_RISE_M + definition.cogHeightM, z: start.z});
  vehicle.heading = start.heading + (direction < 0 ? Math.PI : 0);
  const physics = await PhysicsWorld.create(null, null, vehicle);
  const asphalt: IndexedSurface[] = [], ground: IndexedSurface[] = [];
  const addSurface = vi.spyOn(physics, 'addSurface');
  let pilot: WorldStreamingPilot | undefined;
  vi.stubGlobal('fetch', fetchFromFiles);
  try {
    pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, {
      useStreamedSurfaces: () => {},
      installStreamedSurface: (_id, kind, mesh) => {
        expect(addSurface.mock.calls.at(-1)?.[0]).toBe(mesh);
        if (kind === 'road') asphalt.push(mesh);
        if (kind === 'terrain') ground.push(mesh);
        return () => {};
      },
    }, new AbortController().signal);
    expect(asphalt).toHaveLength(2);
    expect(ground).toHaveLength(2);
    expect(startM + pilot.seamM).toBe(12901);
    const pavement = new SurfaceSampler(asphalt), terrain = new SurfaceSampler(ground);
    let station = start.chainage, shifted = false, steps = 0, deckTicks = 0, minimumWheels = 4, minimumDeckGapM = Infinity;
    const finish = direction > 0 ? route.length - 8 : 8;
    for (; steps < 120 * 90 && direction * (finish - station) > 0; steps++) {
      const {input} = routeFollowingControl(vehicle, route, {
        progressM: station, laneOffsetM: 0, direction, targetSpeedMps: 12, endM: route.length, grip: 1,
      });
      physics.step(input);
      station = route.project(vehicle.position.x, vehicle.position.z, station, 100).chainage;
      if (!shifted && direction * (station - pilot.seamM) > 0) {
        const pose = {...vehicle.position};
        physics.rebase({x: 32, y: 0, z: -32});
        expect(Math.hypot(vehicle.position.x - pose.x, vehicle.position.y - pose.y, vehicle.position.z - pose.z)).toBeLessThan(.001);
        shifted = true;
      }
      if (deck[0] <= startM + station && startM + station <= deck[1]) {
        const {x, z} = vehicle.position;
        const pavedY = pavement.sampleHeight(x, z), terrainY = terrain.sampleHeight(x, z);
        expect(pavedY).toBeDefined();
        expect(terrainY).toBeDefined();
        minimumDeckGapM = Math.min(minimumDeckGapM, pavedY! - terrainY!);
        minimumWheels = Math.min(minimumWheels, Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length);
        deckTicks++;
      }
      if (vehicle.destroyed) break;
    }
    expect(vehicle.destroyed).toBe(false);
    expect(direction * (station - finish)).toBeGreaterThanOrEqual(0);
    expect(deckTicks).toBeGreaterThan(0);
    expect(minimumWheels).toBe(4);
    expect(minimumDeckGapM).toBeGreaterThan(.1);
    expect(shifted).toBe(true);
    console.info(JSON.stringify({direction, endChainageMetres: startM + station, simulatedSeconds: steps * VEHICLE_FIXED_DT,
      deckTicks, minimumWheels, minimumDeckGapM, shifted}));
  } finally {
    pilot?.dispose();
    physics.dispose();
    vi.unstubAllGlobals();
  }
});
