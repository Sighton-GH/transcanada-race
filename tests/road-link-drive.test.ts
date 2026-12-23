import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { hopePreviewPrefetch, stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition, type VehicleInput, type VehicleState } from '../src/vehicles';
import { frameAt } from '../src/world/interchanges';
import { loadWorld } from '../src/world/load-world';
import { highwaySide, linkPlans, linkPoint, type LinkPlan, type P3 } from '../src/world/road-links';
import { registerRoadLinks } from '../src/world/road-link-data';
import type { WorldRoute } from '../src/world/route';
import { madeUpLinks } from './support/made-up-links';

/**
 * G03/G19/G22: a car on the real streamed tiles drives mapped ramps and crossroads
 * (src/world/road-links.ts): off the main line, round a loop, over a flyover, across the
 * highway on its overpass and back on again. No collider is hit, the car never loses the
 * pavement or falls through it. The interchange is made up, so every kind of ramp is there.
 */
const folder = 'assets/geodata/hope-drive/world';
const model = getVehicleDefinition('atlas-v16');
afterEach(() => vi.unstubAllGlobals());

/** Lane-centre path of a link in its direction of travel (the right-hand lane of a two-way road), with 100 m of main line on each end at the highway. */
function linkPath(route: WorldRoute, link: LinkPlan): P3[] {
  const points: P3[] = [], { spec } = link;
  const main = (from: number, toward: number, side: 1 | -1) => Array.from({ length: 50 }, (_, i): P3 => { const s = from + toward * i * 2, f = frameAt(route, s), e = highwaySide(route, s, side), d = e.line - side * 1.85; return [f.x + f.nx * d, e.height, f.z + f.nz * d]; });
  const through = (side: 1 | -1, row: LinkPlan['rows'][number], taper: number, full: number) => { const t = Math.max(0, Math.min(1, (row.s - taper) / (full - taper))); void side; return -1.85 + (1.8 + 1.85) * t; };
  if (link.leaves) { const side = link.leaves.carriageway === 'with' ? 1 : -1; points.push(...main(link.leaves.taperM - side * 100, side, side)); }
  for (const row of link.rows) {
    const end = row.beside ? (link.leaves && Math.abs(row.s - link.leaves.goreM) <= Math.abs(row.s - (link.joins?.goreM ?? Infinity)) && row.u < link.rows.at(-1)!.u / 2 ? link.leaves : link.joins ?? link.leaves) : undefined;
    // On the taper the car changes lanes; past the gore it keeps to the ramp's middle.
    const o = end && (row.s - end.parallelM) * Math.sign(end.goreM - end.taperM) < 0 ? through(1, row, end.taperM, end.parallelM) : spec.oneway ? (row.laneLeft + row.laneRight) / 2 : row.laneRight - 1.8;
    points.push(linkPoint(row, o));
  }
  if (link.joins) { const side = link.joins.carriageway === 'with' ? 1 : -1; points.push(...main(link.joins.taperM + side * 2, side, side)); }
  // Close enough together that the distance to the nearest point is the distance off the line.
  const fine: P3[] = [points[0]!];
  for (let i = 1; i < points.length; i++) { const a = points[i - 1]!, b = points[i]!, n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2])); for (let k = 1; k <= n; k++) fine.push([0, 1, 2].map(j => a[j]! + (b[j]! - a[j]!) * k / n) as P3); }
  return fine;
}

/** Pure pursuit along a path: the test driver only sends steering, throttle and brake. */
function pursue(vehicle: VehicleState, path: readonly P3[], at: number, speedMps: number): VehicleInput {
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

function nearest(path: readonly P3[], x: number, z: number, from: number): number {
  let best = from, distance = Infinity;
  for (let i = Math.max(0, from - 5); i < Math.min(path.length, from + 60); i++) {
    const d = Math.hypot(path[i]![0] - x, path[i]![2] - z);
    if (d < distance) { distance = d; best = i; }
  }
  return best;
}

async function drive(link: LinkPlan, route: WorldRoute, hash: string, terrainHash: string, speedMps: number, chapterIndex: Parameters<typeof WorldStreamingPilot.install>[8]) {
  const path = linkPath(route, link), start = path[0]!, next = path[4]!;
  const vehicle = createVehicleState(model, { x: start[0], y: start[1] + model.cogHeightM + .05, z: start[2] });
  vehicle.heading = Math.atan2(next[0] - start[0], next[2] - start[2]);
  const physics = await PhysicsWorld.create(null, null, vehicle);
  const pilot = await WorldStreamingPilot.install(route, hash, terrainHash, physics, { useStreamedSurfaces() {}, installStreamedSurface() { return () => {}; } }, new AbortController().signal, undefined, 'handoff', chapterIndex, {});
  // Start coverage where the car is, as a restored save does, not at the start of the route.
  pilot.resetCoverage();
  try {
    let least = '', worst = ''; let projected = route.project(start[0], start[2], (link.fromM + link.toM) / 2, 700), at = 0, required = '', worstOff = 0, worstHeight = 0, minWheels = 4;
    for (let tick = 0; tick < 120 * 140 && at < path.length - 9; tick++) {
      const demand = hopePreviewPrefetch(route, { ...streamingDemand(vehicle, projected, 1, 4), actorSpans: [stoppingCollisionSpan(route, vehicle, projected, 1, 5)] });
      const readiness = pilot.readiness(demand), key = readiness.requiredTileIds.join(':');
      if (!readiness.ready || key !== required) { expect((await pilot.prepareCoverage(demand)).ready).toBe(true); required = key; }
      pilot.setOccupiedCollisionSpans([stoppingCollisionSpan(route, vehicle, projected, 1, 1)]);
      physics.step(pursue(vehicle, path, at, speedMps), { grip: 1, gradeRad: Math.atan(projected.sample.grade) });
      const { x, y, z } = vehicle.position;
      projected = route.project(x, z, projected.chainage, 700);
      at = nearest(path, x, z, at);
      expect(vehicle.destroyed).toBe(false);
      expect(physics.impactCount, `hit a collider at ${at}/${path.length} km ${(projected.chainage / 1000).toFixed(3)}`).toBe(0);
      expect(physics.belowStreamedFloor(y)).toBe(false);
      // Once it has settled where it was put down.
      if (tick > 120 && at > 15) {
        const off = Math.hypot(path[at]![0] - x, path[at]![2] - z); if (off > worstOff) { worstOff = off; worst = `${at}/${path.length} km ${(projected.chainage / 1000).toFixed(3)}`; }
        worstHeight = Math.max(worstHeight, Math.abs(y - model.cogHeightM - path[at]![1]));
        const down = Object.values(vehicle.wheels).filter(w => w.grounded).length; if (down < minWheels) { minWheels = down; least = `${at}/${path.length} km ${(projected.chainage / 1000).toFixed(3)}`; }
      }
    }
    return { reached: at >= path.length - 9, worstOff, worstHeight, minWheels, worst, least };
  } finally {
    pilot.dispose();
    physics.dispose();
  }
}

it('G03/G19/G22 drives every kind of mapped ramp and an overpass on the streamed tiles without leaving the pavement', async () => {
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    if (!/^\/world\/[a-zA-Z0-9_./-]+$/.test(path) || path.includes('..')) throw new Error('Unexpected world URL');
    return new Response(Uint8Array.from(readFileSync(join(folder, path.slice('/world/'.length)))));
  };
  vi.stubGlobal('fetch', fetcher);
  const { route, manifest, chapterIndex } = await loadWorld(fetcher, 'hope-preview');
  registerRoadLinks(madeUpLinks(route));
  const failures: string[] = [];
  for (const link of linkPlans(route)[0]!.links) {
    const name = link.spec.id;
    let result: Awaited<ReturnType<typeof drive>>;
    try { result = await drive(link, route, manifest.route.sha256, manifest.terrain!.sha256, 14, chapterIndex); } catch (error) { failures.push(`${name}: ${(error as Error).message.split('\n')[0]}`); continue; }
    const problems = [
      !result.reached && 'did not reach the end',
      result.worstOff >= 2.5 && `${result.worstOff.toFixed(2)} m from the lane centre at ${result.worst}`,
      // Riding on the pavement: suspension travel only, never sunk into it or airborne above it.
      result.worstHeight >= .8 && `${result.worstHeight.toFixed(2)} m above the lane`,
      result.minWheels < 3 && `${result.minWheels} wheels down at ${result.least}`,
    ].filter(Boolean);
    if (problems.length) failures.push(`${name}: ${problems.join(', ')}`);
  }
  expect(failures).toEqual([]);
}, 240_000);
