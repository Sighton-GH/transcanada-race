import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { hopePreviewPrefetch, stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition, type VehicleInput, type VehicleState } from '../src/vehicles';
import { crossSection } from '../src/world/carriageway';
import { oppositeAt } from '../src/world/medians';
import { RAMP_LANE_M, frameAt, interchangePlans, rampPoint, rampRow, type InterchangePlan, type RampPlan, type Vec } from '../src/world/interchanges';
import { loadWorld } from '../src/world/load-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { WorldRoute } from '../src/world/route';
import { HOPE_ROUTE_ID } from '../src/world/highway-lanes';
import { registerRoadLinks } from '../src/world/road-link-data';

// The game draws the mapped ramps and crossroads here (tests/road-links*.test.ts, tests/mapped-ramp-drive.test.ts);
// this file holds the modelled ones to their rules, which a route without mapped roads still gets.
registerRoadLinks({ routeId: HOPE_ROUTE_ID, groups: null });

/**
 * G03/G19/G22: a car on the real streamed tiles (road, terrain, barriers and bridge collision of
 * src/app/world-streaming-pilot.ts) drives interchange ramps: off the main line, up the exit
 * ramp onto the crossroad bridge, and from the crossroad down an entry ramp back onto the
 * main line. No collider is hit, the car never loses the pavement or falls through it.
 */
const folder = 'assets/geodata/hope-drive/world';
const model = getVehicleDefinition('atlas-v16');
afterEach(() => vi.unstubAllGlobals());

/** Rightmost (outside) lane centre of a carriageway, as a lateral offset of the route. */
function outsideLane(route: WorldRoute, s: number, carriageway: 'with' | 'against'): number {
  const width = route.sample(s).width, lane = crossSection(width).laneCentresM.at(-1)!;
  return carriageway === 'with' ? lane : oppositeAt(route, s, width).centreM - lane;
}

/** Lane-centre path of a ramp in its direction of travel, with 120 m of main line on the highway end. */
function rampPath(route: WorldRoute, ramp: RampPlan): Vec[] {
  const points: Vec[] = [];
  for (let q = ramp.qStart - 120; q <= ramp.qEnd - 1; q += 2) {
    if (q < ramp.qStart) {
      const s = ramp.spec.goreM + ramp.toward * q, f = frameAt(route, s), d = outsideLane(route, s, ramp.spec.carriageway);
      points.push([f.x + f.nx * d, f.y + ROAD_SURFACE_RISE_M, f.z + f.nz * d]);
    } else if (q < ramp.qParallel) {
      // Change lanes along the taper, from the outside through lane to the auxiliary lane.
      const row = rampRow(route, ramp, q, true), main = (outsideLane(route, row.s, ramp.spec.carriageway) - row.edge.line) * row.edge.sign;
      const t = (q - ramp.qStart) / (ramp.qParallel - ramp.qStart);
      points.push(rampPoint(row, main + (RAMP_LANE_M / 2 - main) * t));
    } else {
      const row = rampRow(route, ramp, q, q < ramp.qNose);
      points.push(rampPoint(row, (row.laneIn + row.laneOut) / 2));
    }
  }
  return ramp.spec.kind === 'off' ? points : points.reverse();
}

/** Pure pursuit along a path: the test driver only sends steering, throttle and brake. */
function pursue(vehicle: VehicleState, path: readonly Vec[], at: number, speedMps: number): VehicleInput {
  const lookahead = Math.max(8, vehicle.speedMps * .6);
  let k = at;
  while (k < path.length - 1 && Math.hypot(path[k]![0] - vehicle.position.x, path[k]![2] - vehicle.position.z) < lookahead) k++;
  const dx = path[k]![0] - vehicle.position.x, dz = path[k]![2] - vehicle.position.z;
  const right = dx * Math.cos(vehicle.heading) - dz * Math.sin(vehicle.heading);
  const curvature = 2 * right / Math.max(4, dx * dx + dz * dz);
  const steer = Math.max(-1, Math.min(1, Math.atan(model.wheelbaseM * curvature) / model.maxSteerRad));
  const fast = vehicle.speedMps > speedMps;
  return { throttle: fast ? 0 : .6, brake: vehicle.speedMps > speedMps + 2 ? .3 : 0, steer };
}

function nearest(path: readonly Vec[], x: number, z: number, from: number): number {
  let best = from, distance = Infinity;
  for (let i = Math.max(0, from - 5); i < Math.min(path.length, from + 40); i++) {
    const d = Math.hypot(path[i]![0] - x, path[i]![2] - z);
    if (d < distance) { distance = d; best = i; }
  }
  return best;
}

async function drive(plan: InterchangePlan, ramp: RampPlan, route: WorldRoute, hash: string, terrainHash: string, chapterIndex: Parameters<typeof WorldStreamingPilot.install>[8]) {
  const path = rampPath(route, ramp), start = path[0]!, next = path[2]!;
  const vehicle = createVehicleState(model, { x: start[0], y: start[1] + model.cogHeightM + .05, z: start[2] });
  vehicle.heading = Math.atan2(next[0] - start[0], next[2] - start[2]);
  const physics = await PhysicsWorld.create(null, null, vehicle);
  const pilot = await WorldStreamingPilot.install(route, hash, terrainHash, physics, { useStreamedSurfaces() {}, installStreamedSurface() { return () => {}; } }, new AbortController().signal, undefined, 'handoff', chapterIndex, {});
  // Start coverage where the car is, as a restored save does, not at the start of the route.
  pilot.resetCoverage();
  try {
    let projected = route.project(start[0], start[2], ramp.spec.goreM, 400), at = 0, required = '', worstOff = 0, worstHeight = 0, minWheels = 4;
    for (let tick = 0; tick < 120 * 90 && at < path.length - 3; tick++) {
      const demand = hopePreviewPrefetch(route, { ...streamingDemand(vehicle, projected, 1, 4), actorSpans: [stoppingCollisionSpan(route, vehicle, projected, 1, 5)] });
      const readiness = pilot.readiness(demand), key = readiness.requiredTileIds.join(':');
      if (!readiness.ready || key !== required) { expect((await pilot.prepareCoverage(demand)).ready).toBe(true); required = key; }
      pilot.setOccupiedCollisionSpans([stoppingCollisionSpan(route, vehicle, projected, 1, 1)]);
      physics.step(pursue(vehicle, path, at, 17), { grip: 1, gradeRad: Math.atan(projected.sample.grade) });
      const { x, y, z } = vehicle.position;
      projected = route.project(x, z, projected.chainage, 400);
      at = nearest(path, x, z, at);
      expect(vehicle.destroyed).toBe(false);
      expect(physics.impactCount, `${plan.spec.id} ${ramp.spec.carriageway}-${ramp.spec.kind} hit a collider at ${at}/${path.length}`).toBe(0);
      expect(physics.belowStreamedFloor(y)).toBe(false);
      if (tick > 120) {
        worstOff = Math.max(worstOff, Math.hypot(path[at]![0] - x, path[at]![2] - z));
        worstHeight = Math.max(worstHeight, Math.abs(y - model.cogHeightM - path[at]![1]));
        minWheels = Math.min(minWheels, Object.values(vehicle.wheels).filter(w => w.grounded).length);
      }
    }
    return { reached: at >= path.length - 3, worstOff, worstHeight, minWheels, endY: vehicle.position.y - model.cogHeightM, deckY: plan.crossroad.deckY };
  } finally {
    pilot.dispose();
    physics.dispose();
  }
}

it('G03/G19/G22 drives the exit and entry ramps of an interchange on the streamed tiles without leaving the pavement', async () => {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { route, manifest, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
  // TCR_RAMP_EXITS=all (or a comma list of exit numbers) drives every ramp of those interchanges.
  const wanted = process.env.TCR_RAMP_EXITS;
  const plans = wanted === 'all' ? interchangePlans(route) : wanted ? interchangePlans(route).filter(p => wanted.split(',').includes(p.spec.exit)) : [interchangePlans(route).find(p => p.spec.exit === '66')!];
  expect(plans.length).toBeGreaterThan(0);
  const failures: string[] = [];
  for (const plan of plans) for (const ramp of plan.ramps) {
    const name = `${plan.spec.id} ${ramp.spec.carriageway}-${ramp.spec.kind}`;
    if (!wanted && name.endsWith('against-on')) continue;
    let result: Awaited<ReturnType<typeof drive>>;
    try { result = await drive(plan, ramp, route, manifest.route.sha256, manifest.terrain!.sha256, chapterIndex); } catch (error) { failures.push(`${name}: ${(error as Error).message.split('\n')[0]}`); continue; }
    const problems = [
      !result.reached && 'did not reach the end',
      result.worstOff >= 2.5 && `${result.worstOff.toFixed(2)} m from the lane centre`,
      // Riding on the pavement: suspension travel only, never sunk into it or airborne above it.
      result.worstHeight >= .8 && `${result.worstHeight.toFixed(2)} m above the lane`,
      result.minWheels < 3 && `${result.minWheels} wheels down`,
      ramp.spec.kind === 'off' && Math.abs(result.endY - result.deckY) >= 1.2 && `ends ${(result.endY - result.deckY).toFixed(2)} m off the crossroad`,
    ].filter(Boolean);
    if (problems.length) failures.push(`${name}: ${problems.join(', ')}`);
  }
  expect(failures).toEqual([]);
}, process.env.TCR_RAMP_EXITS ? 3_600_000 : 180_000);
