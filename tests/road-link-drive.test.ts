import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { hopePreviewPrefetch, stoppingCollisionSpan, streamingDemand } from '../src/app/swept-collision-span';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState } from '../src/vehicles';
import { loadWorld } from '../src/world/load-world';
import { linkPlans, type LinkPlan } from '../src/world/road-links';
import { registerRoadLinks } from '../src/world/road-link-data';
import type { WorldRoute } from '../src/world/route';
import { linkPath, model, nearest, pursue } from './support/link-driver';
import { madeUpLinks } from './support/made-up-links';

/**
 * G03/G19/G22: a car on the real streamed tiles drives mapped ramps and crossroads
 * (src/world/road-links.ts): off the main line, round a loop, over a flyover, across the
 * highway on its overpass and back on again. No collider is hit, the car never loses the
 * pavement or falls through it. The interchange is made up, so every kind of ramp is there.
 */
const folder = 'assets/geodata/hope-drive/world';
afterEach(() => vi.unstubAllGlobals());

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
