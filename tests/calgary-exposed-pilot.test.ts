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

const hopePilots = process.env.TCR_HOPE_PARALLEL_PILOTS;
const fixtures = [
  {label: 'exported patch pair', directory: process.env.TCR_CALGARY_EXPOSED_PILOT,
    offset: 100_000, cap: 103846.15384615384, seam: 101923.07692307692, routeOffset: false},
  {label: 'native block pair', directory: process.env.TCR_CALGARY_NATIVE_PILOT,
    offset: 342307.6923076923, cap: 346153.8461538461, seam: 344230.76923076925, routeOffset: true},
  {label: 'Hope corridor pair', directory: process.env.TCR_HOPE_JOIN_PILOT,
    offset: 111538.46153846153, cap: 115384.61538461539, seam: 113461.53846153847, routeOffset: true},
  {label: 'Hope LiDAR fit', directory: process.env.TCR_HOPE_LIDAR_PILOT,
    offset: 11375.146027063533, cap: 11644, seam: 11538.461538461539, routeOffset: false},
  {label: 'Hope road pair east of the next bridge', directory: hopePilots && join(hopePilots, 'span-0017-span-0018-pilot'),
    offset: 14438.638677991576, cap: 15403.290455453722, seam: 15384.615384615385, routeOffset: false,
    dataset: 'calgary-exposed-pilot-515f5fa9db27d6b5'},
  {label: 'Hope Water Avenue approach', directory: hopePilots && join(hopePilots, 'span-0104-span-0105-pilot'),
    offset: 170553.06318210647, cap: 171274.7337128037, seam: 171153.84615384616, routeOffset: false,
    dataset: 'calgary-exposed-pilot-8813a5967eddb127'},
] as const;

for (const fixture of fixtures) {
const {label, directory, offset, cap, seam, routeOffset} = fixture;
it.skipIf(!directory).each([1, -1] as const)(`G02/G03/G06/G22 traverses the Calgary ${label} (direction %s)`, async direction => {
  const directoryWorld = join(directory!, 'fixture-calgary-exposed', 'world');
  const fetchFromFiles: typeof fetch = async input => {
    const url = new URL(String(input), 'http://calgary-fixture.invalid');
    if (url.origin !== 'http://calgary-fixture.invalid' || !/^\/world\/[a-z\d/-]+\.(json|bin)$/.test(url.pathname)) return new Response(null, {status: 404});
    return new Response(Uint8Array.from(readFileSync(join(directoryWorld, url.pathname.slice('/world/'.length)))));
  };
  const {route, manifest} = await loadWorld(fetchFromFiles);
  if ('dataset' in fixture) expect(route.id).toBe(fixture.dataset);
  const pilotManifest = JSON.parse(readFileSync(join(directoryWorld, 'stream-pilot', 'manifest.json'), 'utf8'));
  const descriptors = parseNationalManifest(pilotManifest).tiles;
  expect(pilotManifest.nationalChainageOffsetMetres).toBe(offset);
  expect(route.data.nationalChainageOffsetMetres).toBe(routeOffset ? offset : undefined);
  expect(route.length).toBe(cap - offset);
  expect(route.fullRouteComplete).toBe(false);
  expect(descriptors).toHaveLength(2);
  const from = direction > 0 ? 8 : route.length - 8;
  const finish = direction > 0 ? route.length - 12 : 12;
  const start = route.sample(from);
  const def = getVehicleDefinition('atlas-v16');
  const vehicle = createVehicleState(def, {x: start.x, y: start.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: start.z});
  vehicle.heading = start.heading + (direction < 0 ? Math.PI : 0);
  const physics = await PhysicsWorld.create(null, null, vehicle);
  let pilot: WorldStreamingPilot | undefined;
  const leases = new Set<string>();
  vi.stubGlobal('fetch', fetchFromFiles);
  try {
    pilot = await WorldStreamingPilot.install(route, manifest.route.sha256, manifest.terrain!.sha256, physics, {
      useStreamedSurfaces() {},
      installStreamedSurface(id, kind) {
        const key = `${id}:${kind}`;
        expect(leases.has(key)).toBe(false);
        leases.add(key);
        return () => { leases.delete(key); };
      },
    }, new AbortController().signal);
    expect(leases.size).toBe(6);
    expect(pilot.seamM).toBe(seam - offset);
    expect(pilot.diagnostics(from).ids).toEqual(descriptors.map(t => t.id));
    expect(pilot.tileIdAt(from)).toBe(descriptors[direction > 0 ? 0 : 1]!.id);
    physics.rebase({x: Math.round(start.x / 256) * 256, y: 0, z: Math.round(start.z / 256) * 256});
    let station = from, shifted = false, ticks = 0, seamTicks = 0, minimumSeamWheels = 4, minimumWheelsAfterLaunch = 4;
    let maximumStationStepM = 0, maximumRebaseDriftM = 0, maximumCentreDistanceM = 0;
    let drivenHorizontalM = 0;
    for (; ticks < 60_000 && direction * (finish - station) > 0; ticks++) {
      const {input} = routeFollowingControl(vehicle, route, {progressM: station, direction, laneOffsetM: 0, targetSpeedMps: 16, endM: route.length, grip: 1});
      const previous = {...vehicle.position};
      physics.step(input);
      const current = vehicle.position;
      drivenHorizontalM += Math.hypot(current.x - previous.x, current.z - previous.z);
      const next = route.project(vehicle.position.x, vehicle.position.z, station, 40);
      maximumStationStepM = Math.max(maximumStationStepM, Math.abs(next.chainage - station));
      maximumCentreDistanceM = Math.max(maximumCentreDistanceM, next.distance);
      station = next.chainage;
      if (!shifted && direction * (station - pilot.seamM) > 0) {
        const pose = {...vehicle.position};
        physics.rebase({x: Math.round((pose.x - physics.origin.x) / 16) * 16, y: 0, z: Math.round((pose.z - physics.origin.z) / 16) * 16});
        const p = vehicle.position;
        maximumRebaseDriftM = Math.hypot(p.x - pose.x, p.y - pose.y, p.z - pose.z);
        shifted = true;
      }
      const wheels = Object.values(vehicle.wheels).filter(wheel => wheel.grounded).length;
      if (ticks >= 240) minimumWheelsAfterLaunch = Math.min(minimumWheelsAfterLaunch, wheels);
      if (Math.abs(station - pilot.seamM) <= 8) {
        seamTicks++;
        minimumSeamWheels = Math.min(minimumSeamWheels, wheels);
      }
      if (vehicle.destroyed || physics.impactCount > 0) break;
    }
    console.info(JSON.stringify({direction, fromCanonicalM: from + offset, toCanonicalM: station + offset, seamCanonicalM: offset + pilot.seamM,
      ticks, simulatedSeconds: ticks * VEHICLE_FIXED_DT, distanceM: vehicle.distanceM, drivenHorizontalM, shifted, maximumRebaseDriftM, maximumStationStepM,
      maximumCentreDistanceM, seamTicks, minimumSeamWheels, minimumWheelsAfterLaunch, impacts: physics.impactCount}));
    expect(vehicle.destroyed).toBe(false);
    expect(physics.impactCount).toBe(0);
    expect(direction * (station - finish)).toBeGreaterThanOrEqual(0);
    // Station projection and the odometer are not independent position witnesses.
    const traversedStationsM = Math.abs(station - from);
    expect(Math.abs(drivenHorizontalM - traversedStationsM) / traversedStationsM).toBeLessThan(.005);
    expect(maximumStationStepM).toBeLessThan(.3);
    expect(maximumCentreDistanceM).toBeLessThan(2);
    expect(pilot.tileIdAt(station)).toBe(descriptors[direction > 0 ? 1 : 0]!.id);
    expect(shifted).toBe(true);
    expect(maximumRebaseDriftM).toBeLessThan(.001);
    expect(seamTicks).toBeGreaterThan(10);
    expect(minimumSeamWheels).toBe(4);
    expect(minimumWheelsAfterLaunch).toBeGreaterThanOrEqual(3);
  } finally {
    try { pilot?.dispose(); } finally { physics.dispose(); vi.unstubAllGlobals(); }
  }
  expect(leases.size).toBe(0);
}, 90_000);
}
