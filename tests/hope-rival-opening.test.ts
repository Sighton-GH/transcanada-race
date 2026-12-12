import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { PhysicalAgentCoordinator, type PhysicalAgentContext } from '../src/ai/physical-agents';
import { createRivals } from '../src/ai/rivals';
import { DIVIDED_FREEWAY_LANES } from '../src/ai/traffic';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition, VEHICLE_FIXED_DT } from '../src/vehicles';
import { carriagewayLayout } from '../src/world/carriageway';
import { loadWorld } from '../src/world/load-world';
import { buildRoadChainageSampler } from '../src/world/road-chainage';
import { buildRoadGeometry, ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';

const root = process.env.TCR_HOPE_RIVAL_OPENING;
const roadHash = 'b49a78331277f9873686c02c58909c1b4003cbf0984fda97c21cb06a84952f0f';

function vehicleAt(route: WorldRoute, modelId: string, chainageM: number, lane: number) {
  const point = route.sample(chainageM), model = getVehicleDefinition(modelId);
  const lateral = carriagewayLayout(point.width).laneCentresM[lane]!;
  const vehicle = createVehicleState(model, {
    x: point.x + Math.cos(point.heading) * lateral,
    y: point.y + ROAD_SURFACE_RISE_M + model.cogHeightM,
    z: point.z - Math.sin(point.heading) * lateral,
  });
  vehicle.heading = point.heading;
  return vehicle;
}

it.skipIf(!root)('G03/G06/G09/G22 follows the first Hope road bend with authoritative rival progress', async () => {
  const fetcher: typeof fetch = async input => {
    const url = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(url) || url.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(root!, url.slice('/world/'.length)))));
  };
  const { route, manifest, terrain } = await loadWorld(fetcher, 'hope-preview');
  expect(route.id).toBe('nrn-bc-hope-offline-v1');
  expect(manifest.route.sha256).toBe(roadHash);
  const geometry = buildRoadGeometry(route);
  const sampleSurface = buildRoadChainageSampler({
    positions: Float32Array.from(geometry.positions), indices: Uint32Array.from(geometry.indices),
  }, geometry.samples.map(sample => sample.chainage));

  const physics = await PhysicsWorld.create(null, null, vehicleAt(route, 'atlas-v16', 180, 1));
  let pilot: WorldStreamingPilot | undefined;
  const rivals = createRivals(['atlas-v16']).slice(0, 1), rival = rivals[0]!;
  rival.status = 'racing';
  rival.releaseS = 0;
  rival.progressM = 12;
  rival.vehicle = vehicleAt(route, rival.carId, 12, rival.lane);
  const coordinator = new PhysicalAgentCoordinator(physics, route);
  const context: PhysicalAgentContext = {
    elapsedS: 0, playerProgressM: 180, environment: {grip: 1}, roadChainageAt: sampleSurface,
    routeMetadata: {id: route.id, hash: roadHash, lengthM: route.length, availableLengthM: route.length,
      complete: false, roadSpeedMps: 27.8, trafficLanes: DIVIDED_FREEWAY_LANES},
  };
  function step() {
    coordinator.prepare(rivals, context);
    physics.step({throttle: 0, brake: 1, steer: 0}, context.environment);
    coordinator.finish(rivals, context);
    context.elapsedS += VEHICLE_FIXED_DT;
  }

  vi.stubGlobal('fetch', fetcher);
  try {
    pilot = await WorldStreamingPilot.install(route, roadHash, manifest.terrain!.sha256, physics, {
      useStreamedSurfaces() {}, installStreamedSurface() { return () => {}; },
    }, new AbortController().signal, undefined, 'handoff', undefined, {waterLevelLocal: terrain.waterLevelLocal});
    const corner = [];
    for (let tick = 0; tick < 120 * 18; tick++) {
      step();
      if (rival.progressM < 38 || rival.progressM > 48 || tick % 12 !== 0) continue;
      const position = rival.vehicle.position;
      const projected = route.project(position.x, position.z, rival.progressM, 60);
      corner.push({tick, progressM: rival.progressM, nearestM: projected.chainage,
        surfaceM: sampleSurface(position), speedMps: rival.speedMps,
        groundedWheels: Object.values(rival.vehicle.wheels).filter(wheel => wheel.grounded).length});
    }
    console.info(JSON.stringify({routeHash: roadHash, corner, progressM: rival.progressM,
      distanceM: rival.vehicle.distanceM, rejectedProjections: coordinator.counts.rejectedProjections}));
    expect(corner.length).toBeGreaterThan(4);
    expect(corner.every(row => row.surfaceM === row.progressM && row.groundedWheels === 4)).toBe(true);
    expect(rival.progressM).toBeGreaterThan(300);
    expect(coordinator.counts.rejectedProjections).toBe(0);

    const surfaceProgress = rival.progressM;
    context.roadChainageAt = () => undefined;
    step();
    expect(rival.progressM).toBeGreaterThan(surfaceProgress);
    expect(coordinator.counts.rejectedProjections).toBe(0);

    const lastProgress = rival.progressM;
    context.roadChainageAt = () => lastProgress + 50;
    step();
    expect(rival.progressM).toBe(lastProgress);
    expect(coordinator.counts.rejectedProjections).toBe(1);
  } finally { pilot?.dispose(); physics.dispose(); vi.unstubAllGlobals(); }
});
