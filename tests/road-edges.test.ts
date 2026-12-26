/**
 * PHY-04, GEO-08: a car that leaves the road can drive back onto it. Drives ended on edges that nobody could see:
 * the car's floor dug into the end of a pavement sheet, or into a seam between two pieces of ground, and stopped dead.
 *
 * The normal run crosses the edges of two stretches where that happened most. The whole road takes hours; run a part of it
 * after changing the ground, verges, ramps or the physics:
 *
 *   TCR_EDGES=80-90 npx vitest run tests/road-edges.test.ts --reporter=verbose
 */
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import type { SurfaceMesh } from '../src/render/world';
import { createVehicleState } from '../src/vehicles';
import { EDGE_WALL_M, edgeAprons } from '../src/world/edge-aprons';
import { driveOverEdges } from './support/edge-drive';
import { model } from './support/link-driver';

/** A car that loses this much speed at once was stopped dead. */
const DEAD_STOP_MPS = 10;
const WAYS = [{ speedMps: 28, degrees: 12 }, { speedMps: 14, degrees: 35 }] as const;
const mesh = (positions: number[], indices: number[]): SurfaceMesh => ({ positions: Float32Array.from(positions), indices: Uint32Array.from(indices) });
/** A level sheet, facing up. */
const sheet = (x0: number, x1: number, z0: number, z1: number, y: number) => mesh([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1], [0, 2, 1, 0, 3, 2]);

describe('the ground under a car', () => {
  /** Drives across the plane x = 0 at an angle; gives the speed that is left and the hits. */
  async function crossing(surfaces: ReadonlyArray<readonly [SurfaceMesh, boolean]>, degrees: number, speedMps: number) {
    const a = degrees * Math.PI / 180, back = 8 / Math.sin(a), car = createVehicleState(model, { x: -8, y: model.cogHeightM + .02, z: -Math.cos(a) * back });
    car.heading = a; car.speedMps = speedMps;
    const physics = await PhysicsWorld.create(null, null, car); for (const [surface, terrain] of surfaces) physics.addSurface(surface, undefined, terrain);
    try {
      let most = 0; const speeds: number[] = [];
      for (let k = 0; k < 120 * (back + 8 / Math.sin(a)) / speedMps; k++) { physics.step({ throttle: 0, brake: 0, steer: 0 }, { grip: 1, gradeRad: 0, ambientTemperatureC: 15, windForwardMps: 0 }); speeds.push(Math.hypot(car.speedMps, car.lateralSpeedMps)); if (k > 12) most = Math.max(most, speeds[k - 12]! - speeds[k]!); }
      return { most, x: car.position.x, hits: physics.impactCount };
    } finally { physics.dispose(); }
  }
  const low = [sheet(-60, 0, -120, 120, 0), true] as const;
  /** The higher side, with the steep face that closes its edge. */
  const step = (y: number) => [low, [sheet(.1, 60, -120, 120, y), false], [mesh([0, 0, -120, .1, y, -120, .1, y, 120, 0, 0, 120], [0, 2, 1, 0, 3, 2]), true]] as const;

  it.each([[12, 28], [35, 14], [90, 14]])('lets a car over a low edge at %i degrees and %i m/s', async (degrees, speed) => {
    for (const y of [.06, .12, .18]) { const { most, x } = await crossing(step(y), degrees, speed); expect(x, `${y} m high`).toBeGreaterThan(4); expect(most, `${y} m high`).toBeLessThan(4); }
  }, 30_000);
  it('still stops a car at a wall of earth', async () => {
    const { x, hits } = await crossing(step(1.4), 90, 14); expect(x).toBeLessThan(0); expect(hits).toBeGreaterThan(0);
  }, 30_000);
});

describe('slopes at open edges', () => {
  const ground = sheet(-40, 40, -40, 40, 0), aprons = (y: number) => edgeAprons([sheet(-5, 5, -20, 20, y)], ground);
  it('joins a sheet that ends above the ground to it, all the way round, facing up', () => {
    const { positions: p, indices } = aprons(.4); expect(indices.length).toBeGreaterThanOrEqual(20 * 6);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3] as const;
      expect((p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!) - (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!)).toBeGreaterThan(0);
    }
    const heights = [...p].filter((_, i) => i % 3 === 1); expect(Math.max(...heights)).toBeCloseTo(.38, 5); expect(Math.min(...heights)).toBeLessThan(0);
    // Gentle enough to drive up.
    expect(Math.max(...[...p].filter((_, i) => i % 3 === 0))).toBeGreaterThan(5.7);
  });
  it('leaves an edge that lies on the ground, and the top of a wall', () => { expect(aprons(.03).indices.length).toBe(0); expect(aprons(EDGE_WALL_M + .5).indices.length).toBe(0); });
});

describe('the edges of the road as they are built', () => {
  const dead = ({ caught }: Awaited<ReturnType<typeof driveOverEdges>>) => caught.filter(c => !c.thrown && c.jolt > DEAD_STOP_MPS).map(c => c.where);
  it.each([['North Vancouver', 17_000, 17_500, 25], ['Abbotsford', 82_400, 82_900, 25]])('lets a car off the road and back on: %s', async (_name, from, to, every) => {
    const result = await driveOverEdges(from, to, every, WAYS); expect(result.crossings).toBeGreaterThan(200); expect(dead(result)).toEqual([]);
  }, 240_000);

  const asked = process.env.TCR_EDGES?.split('-').map(Number);
  it.skipIf(!asked)('lets a car off the road and back on where asked', async () => {
    const found: string[] = []; let crossings = 0;
    for (let s = asked![0]! * 1000; s < asked![1]! * 1000; s += 2000) { const result = await driveOverEdges(s, Math.min(asked![1]! * 1000, s + 2000), Number(process.env.TCR_EDGES_EVERY ?? 40), WAYS); crossings += result.crossings; for (const where of dead(result)) { found.push(where); console.log(where); } }
    console.log(`${found.length} dead stops in ${crossings} crossings`); expect(found).toEqual([]);
  }, 8 * 3_600_000);
});
