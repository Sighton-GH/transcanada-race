import { expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, getVehicleDefinition, IDLE_INPUT, VEHICLES, type VehicleDefinition, type VehicleState } from '../src/vehicles';
import { absorb, archLoad, scrubForce, travel, validCollapse } from '../src/vehicles/crumple';

// G06/G08: a car gives way over the length of its nose, tail or side; the change in speed stays that of its weight.
const flat = { positions: new Float32Array([-600, 0, -600, 600, 0, -600, -600, 0, 600, 600, 0, 600]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const block = { positions: new Float32Array([-20, -1, 30, 20, -1, 30, -20, 3, 30, 20, 3, 30]), indices: new Uint32Array([0, 2, 1, 1, 2, 3, 0, 1, 2, 1, 3, 2]) };
async function headOn(car: string, kmh: number) {
  const state = createVehicleState(car, { x: 0, y: .62, z: 20 - kmh / 20 }); state.speedMps = kmh / 3.6; const world = await PhysicsWorld.create(flat, null, state); world.addSurface(block);
  let peak = 0, hard = 0, was = state.speedMps; for (let i = 0; i < 360; i++) { world.step(IDLE_INPUT); const v = world.body.linvel().z, g = Math.abs(v - was) * 120 / 9.81; peak = Math.max(peak, g); if (g > 5) hard++; was = v; }
  const v = world.body.linvel(); world.dispose(); return { peak, hard, left: Math.hypot(v.x, v.z), state };
}
it.each(VEHICLES.map(v => v.id))('%s stops against concrete over several hundredths of a second, deeper the faster', async car => {
  const slow = await headOn(car, 30), town = await headOn(car, 50), fast = await headOn(car, 100), most = travel(getVehicleDefinition(car), 'front');
  // At 50 km/h real cars take 30 to 50 g; as one stiff block it was 175.
  expect(town.peak).toBeLessThan(80); expect(town.hard).toBeGreaterThanOrEqual(5); for (const r of [slow, town, fast]) expect(r.left).toBeLessThan(2);
  expect(slow.state.collapse!.front).toBeGreaterThan(.08); expect(town.state.collapse!.front).toBeGreaterThan(slow.state.collapse!.front); expect(fast.state.collapse!.front).toBeCloseTo(most, 2);
  expect(slow.state.damage.structure).toBeGreaterThan(.01); expect(town.state.damage.structure).toBeGreaterThan(slow.state.damage.structure * 1.5); expect(fast.state.damage.structure).toBeGreaterThan(town.state.damage.structure * 2);
  expect(slow.state.collapse!.airbagS).toBeDefined();
}, 30_000);
it('never gives back more speed than there was, and stops at the end of its length', () => {
  for (const massKg of [1350, 2050]) {
    const def = { lengthM: 4.6, widthM: 1.9, massKg } as VehicleDefinition, state = { elapsedS: 0 } as VehicleState; let v = 330 / 3.6 * Math.sin(Math.PI / 6);
    for (let i = 0; i < 20; i++) { const next = absorb(state, def, 'left', v, 1 / 120); expect(next).toBeLessThanOrEqual(v); v = next; }
    expect(state.collapse!.left).toBeLessThanOrEqual(travel(def, 'left')); expect(v).toBe(0);
  }
});
it('a side that was hit holds its own front wheel, and the car pulls that way but can be held', async () => {
  const z = { front: .2, left: .24, right: 0, rear: 0, coolant: 1 }; expect(archLoad(z, true)).toBeGreaterThan(.4); expect(archLoad(z, false)).toBe(0);
  const state = createVehicleState('atlas-v16', { x: 0, y: .62, z: -500 }); state.speedMps = 27; state.collapse = { ...z, front: 0, left: 0, right: .21 };
  const world = await PhysicsWorld.create(flat, null, state); for (let i = 0; i < 360; i++) world.step({ ...IDLE_INPUT, throttle: .2 });
  expect(state.position.x).toBeGreaterThan(1); expect(state.position.x).toBeLessThan(7);
  for (let i = 0; i < 900; i++) world.step({ ...IDLE_INPUT, throttle: .2, steer: Math.max(-1, Math.min(1, -state.position.x * .02 - state.heading * 1.5)) }); expect(Math.abs(state.position.x)).toBeLessThan(6); world.dispose();
});
it.each([-30, 0, 30])('a wheel that rubs in its arch only takes speed at %d m/s', speed => {
  const force = scrubForce(1, speed, 5000); expect(force * speed).toBeLessThanOrEqual(0); expect(Math.abs(force)).toBeLessThanOrEqual(3400 + 1e-6);
});
it('takes a vehicle from before this, and refuses impossible lengths', () => {
  expect(validCollapse()).toBe(true); expect(validCollapse({ left: 0, right: 0, front: -1, rear: 0, coolant: 1 })).toBe(false);
});
