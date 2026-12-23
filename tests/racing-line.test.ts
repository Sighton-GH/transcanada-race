import { describe, expect, it, vi } from 'vitest';
import { RacingLine } from '../src/ai/racing-line';
import { routeFollowingControl } from '../src/ai/physical-agents';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import type { WorldRoute } from '../src/world/route';

/** A winding 60 km road. */
function windingRoute(): WorldRoute {
  const at = (s: number) => ({ x: 120 * Math.sin(s / 400) + 40 * Math.sin(s / 90), z: s });
  const sample = vi.fn((chainage: number) => {
    const s = Math.max(0, Math.min(60_000, chainage)), a = at(s - 1), b = at(s + 1);
    return { ...at(s), y: 0, chainage: s, width: 11, heading: Math.atan2(b.x - a.x, b.z - a.z), grade: 0 };
  });
  return { length: 60_000, sample } as unknown as WorldRoute;
}
const limits = (_s: number, width: number) => [1.3 - width / 2, width / 2 - 1.3] as const;

describe('racing line cache', () => {
  it('does not work the line out again when one step asks near the car and under rivals far away', () => {
    const route = windingRoute(), line = new RacingLine(route, { limits }), sample = vi.mocked(route.sample);
    const asked = [20_000, 21_900, 100, 55_000, 38_000];
    const first = asked.map(s => [line.offsetAt(s), line.curvatureAt(s)]), solved = sample.mock.calls.length;
    for (let step = 0; step < 20; step++) expect(asked.map(s => [line.offsetAt(s), line.curvatureAt(s)])).toEqual(first);
    expect(sample.mock.calls.length).toBe(solved);
  });
  it('gives the same line whatever was asked before, and keeps a bounded number of pieces', () => {
    const route = windingRoute(), short = { limits, chunkM: 600, overlapM: 200 };
    const driven = new RacingLine(route, short);
    for (let s = 0; s < 60_000; s += 300) driven.offsetAt(s);
    expect(driven.solvedChunks).toBeLessThanOrEqual(40);
    for (const s of [50, 12_345, 30_500, 59_900]) {
      const fresh = new RacingLine(route, short);
      expect(driven.offsetAt(s)).toBe(fresh.offsetAt(s)); expect(driven.curvatureAt(s)).toBe(fresh.curvatureAt(s));
    }
  });
  it('never asks for the path under a car behind, which cannot slow the driver', () => {
    const route = windingRoute(), def = getVehicleDefinition('northstar-rs'), here = route.sample(20_000);
    const state = createVehicleState(def, { x: here.x, y: 0, z: here.z }); state.heading = here.heading; state.speedMps = 30;
    const offsetAt = vi.fn((_s: number) => 0);
    const car = (id: string, progressM: number) => ({ id, progressM, laneOffsetM: 0, direction: 1 as const, speedMps: 20, lengthM: 4.6, widthM: 1.9 });
    const plan = { progressM: 20_000, laneOffsetM: 0, targetSpeedMps: 60, endM: route.length, path: { offsetAt, curvatureAt: () => 0 } };
    const alone = routeFollowingControl(state, route, plan), behind = routeFollowingControl(state, route, { ...plan, obstacles: [car('far', 100), car('near', 19_980)] });
    expect(behind).toEqual(alone);
    expect(Math.min(...offsetAt.mock.calls.map(([s]) => s))).toBeGreaterThanOrEqual(20_000);
    expect(routeFollowingControl(state, route, { ...plan, obstacles: [car('ahead', 20_030)] }).targetSpeedMps).toBeLessThan(alone.targetSpeedMps);
  });
});
