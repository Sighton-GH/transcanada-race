import { afterEach, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, IDLE_INPUT } from '../src/vehicles';
import { loads } from '../src/world/scene-loads';

const flat = { positions: new Float32Array([-900, 0, -900, 900, 0, -900, -900, 0, 1500, 900, 0, 1500]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const wall = { positions: new Float32Array([-9, -.3, 20, 9, -.3, 20, -9, 4, 20, 9, 4, 20]), indices: new Uint32Array([0, 1, 2, 1, 3, 2, 0, 2, 1, 1, 2, 3]) };
afterEach(() => loads.clear());
const crash = async (model: string, kmh: number) => {
  const state = createVehicleState(model, { x: 0, y: 1.4, z: 0 }); state.speedMps = kmh / 3.6;
  const world = await PhysicsWorld.create(flat, null, state); world.addSurface(wall); return world;
};
it.each(['traffic-logs', 'traffic-truck'])('G06 %s loses part of its load in a hard crash; it comes to rest on the road, and is kept by a save', async model => {
  const world = await crash(model, 90); for (let i = 0; i < 120 * 8; i++) world.step(IDLE_INPUT);
  expect(loads.size).toBe(4);
  for (const load of loads) { expect(load.y).toBeGreaterThan(-.1); expect(load.y).toBeLessThan(3); }
  const kept = structuredClone(world.surroundings(0)); expect(kept.cargo).toHaveLength(4);
  for (const load of kept.cargo!) expect(Math.hypot(load.velocity!.x, load.velocity!.z)).toBeLessThan(3);
  world.restoreSurroundings(kept); expect(loads.size).toBe(4); world.mendSurroundings(); expect(loads.size).toBe(0); world.dispose();
});
it('G06 keeps its load in a light knock, and a car has none', async () => {
  for (const [model, kmh] of [['traffic-truck', 20], ['atlas-v16', 120]] as const) { const world = await crash(model, kmh); for (let i = 0; i < 480; i++) world.step(IDLE_INPUT); expect(loads.size, model).toBe(0); world.dispose(); }
});
