import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, getVehicleDefinition, IDLE_INPUT, validateVehicleState, VEHICLE_FIXED_DT } from '../src/vehicles';
import type { VehicleInput } from '../src/vehicles';

const flat = {
  positions: new Float32Array([-1000, 0, -1000, 1000, 0, -1000, -1000, 0, 5000, 1000, 0, 5000]),
  indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
};
const owned: PhysicsWorld[] = [];
async function setup(y = 0.7, speed = 0) {
  const state = createVehicleState('atlas-v16', { x: 0, y, z: 0 }); state.speedMps = speed;
  const world = await PhysicsWorld.create(flat, null, state); owned.push(world); return world;
}
function run(world: PhysicsWorld, seconds: number, input: VehicleInput = IDLE_INPUT) {
  for (let n = 0; n < Math.round(seconds / VEHICLE_FIXED_DT); n++) world.step(input);
}
afterEach(() => { for (const w of owned) w.dispose(); owned.length = 0; });

describe('actual Rapier chassis and CCD (G06/G08; synthetic fixtures)', () => {
  it('prepares the solver without advancing or populating either live spawn', async () => {
    const first = createVehicleState('atlas-v16', { x: 12, y: 1.25, z: 20 });
    const second = createVehicleState('aurora-e', { x: -4, y: 0.75, z: 60 });
    const expected = structuredClone([first, second]);
    const worlds = await Promise.all([PhysicsWorld.create(flat, null, first), PhysicsWorld.create(null, null, second)]);
    owned.push(...worlds);
    expect(worlds.map(world => world.state)).toEqual(expected);
    expect(worlds.map(world => world.body.translation())).toEqual(expected.map(state => ({ ...state.position })));
    expect(worlds.map(world => world.lowestStaticCollisionY)).toEqual([0, null]);
    expect(worlds.map(world => world.impactCount)).toEqual([0, 0]);
  });

  it('settles on four suspension contacts at physical ride height and exact configured mass', async () => {
    const w = await setup(1.2); run(w, 5);
    const def = getVehicleDefinition(w.state.definitionId);
    expect(w.body.mass()).toBeCloseTo(def.massKg, 2);
    expect(w.body.translation().y).toBeGreaterThan(def.cogHeightM - 0.04);
    expect(w.body.translation().y).toBeLessThan(def.cogHeightM + 0.04);
    expect(Math.abs(w.body.linvel().y)).toBeLessThan(0.03);
    expect(Object.values(w.state.wheels).every(wheel => wheel.grounded)).toBe(true);
    expect(w.state.destroyed).toBe(false);
  });
  it('drives using forces, turns right, and brakes without transform teleportation', async () => {
    const w = await setup(); run(w, 2);
    run(w, 8, { throttle: 1, brake: 0, steer: 0, performanceMode: true });
    expect(w.state.speedMps).toBeGreaterThan(40); expect(w.body.translation().z).toBeGreaterThan(130);
    run(w, 1.5, { throttle: 0.2, brake: 0, steer: 0.15 });
    expect(w.state.position.x).toBeGreaterThan(1); expect(w.state.heading).toBeGreaterThan(0);
    run(w, 15, { throttle: 0, brake: 1, steer: 0 });
    expect(Math.abs(w.state.speedMps)).toBeLessThan(0.5); expect(validateVehicleState(w.state)).toBe(true);
  });
  it('holds a braked car on a grade without applying gravity twice or flipping velocity', async () => {
    const positions = new Float32Array(flat.positions);
    for (let i = 0; i < positions.length; i += 3) positions[i + 1] = positions[i + 2]! * 0.08;
    const state = createVehicleState('atlas-v16', { x: 0, y: 0.8, z: 0 });
    const w = await PhysicsWorld.create({ positions, indices: flat.indices }, null, state); owned.push(w);
    run(w, 4, { throttle: 0, brake: 1, steer: 0 });
    const start = w.state.position.z; run(w, 5, { throttle: 0, brake: 1, steer: 0 });
    expect(Math.abs(w.state.position.z - start)).toBeLessThan(0.1);
    expect(Math.abs(w.state.speedMps)).toBeLessThan(0.05);
    expect(w.state.destroyed).toBe(false);
  });
  it('CCD catches a thin barrier at 468 km/h and applies impact damage from contact impulses', async () => {
    const w = await setup(0.39, 130);
    w.addBoxObstacle({ x: 0, y: 2, z: 50 }, { x: 50, y: 2, z: 0.02 });
    run(w, 2);
    expect(w.state.position.z).toBeLessThan(50);
    expect(w.impactCount).toBeGreaterThan(0); expect(w.peakImpactDeltaVMps).toBeGreaterThan(20);
    expect(w.lastImpact?.otherActorId).toBeNull();
    expect(w.state.destroyed).toBe(true); expect(w.state.damage.body).toBeGreaterThan(0.5);
  });
  it('30/60/120 display schedules produce the same 120 Hz physical result', async () => {
    const states = [];
    for (const fps of [30, 60, 120]) {
      const w = await setup();
      for (let frame = 0; frame < fps * 5; frame++) for (let tick = 0; tick < 120 / fps; tick++) w.step({ throttle: 0.5, brake: 0, steer: 0.05 });
      states.push({ position: { ...w.state.position }, speed: w.state.speedMps, fuel: w.state.fuelL });
    }
    expect(states[1]).toEqual(states[0]); expect(states[2]).toEqual(states[0]);
  });
  it('tracks the world-space lowest static collision across rebase, insertion and removal', async () => {
    const w = await PhysicsWorld.create(null, null, createVehicleState('atlas-v16')); owned.push(w);
    expect(w.lowestStaticCollisionY).toBeNull();
    const surface = w.addSurface({
      positions: new Float32Array([-1, -8, -1, 1, -7, -1, 0, -6, 1]),
      indices: new Uint32Array([0, 1, 2]),
    });
    expect(w.lowestStaticCollisionY).toBe(-8);
    w.rebase({ x: 100, y: 123, z: 200 });
    expect(w.lowestStaticCollisionY).toBe(-8);
    const box = w.addBoxObstacle({ x: 0, y: -20, z: 0 }, { x: 1, y: 2, z: 1 });
    expect(w.lowestStaticCollisionY).toBe(-22);
    w.removeObstacle(box);
    expect(w.lowestStaticCollisionY).toBe(-8);
    w.removeSurface(surface);
    expect(w.lowestStaticCollisionY).toBeNull();
  });
  it('origin rebases preserve global state and collision contacts', async () => {
    const w = await setup(); run(w, 2);
    const before = structuredClone(w.state.position);
    w.rebase({ x: 1000, y: 0, z: 500 });
    expect(w.state.position.x).toBeCloseTo(before.x, 3); expect(w.state.position.z).toBeCloseTo(before.z, 3);
    expect(w.body.translation().x).toBeCloseTo(before.x - 1000, 3);
    w.step(IDLE_INPUT); expect(Object.values(w.state.wheels).every(wheel => wheel.grounded)).toBe(true);
    run(w, 2); expect(w.state.position.y).toBeCloseTo(before.y, 2);
    expect(Object.values(w.state.wheels).every(wheel => wheel.grounded)).toBe(true);
  });
  it('checkpoint restore resets actual chassis and rejects invalid integration steps', async () => {
    const w = await setup(); run(w, 3, { throttle: 1, brake: 0, steer: 0 });
    const checkpoint = createVehicleState('aurora-e', { x: 12, y: 0.5, z: 22 }); checkpoint.heading = 0.4;
    w.setVehicle(checkpoint);
    expect(w.body.translation()).toMatchObject({ x: 12, y: 0.5, z: 22 });
    expect(w.body.mass()).toBeCloseTo(getVehicleDefinition('aurora-e').massKg, 2);
    expect(w.state.definitionId).toBe('aurora-e');
    expect(() => w.step(IDLE_INPUT, {}, 1 / 30)).toThrow();
  });
  it('advances a nearby dynamic rival with the same force/resource model and no transform writes', async () => {
    const w = await setup(); run(w, 1);
    const state = createVehicleState('aurora-e', { x: 5, y: 0.5, z: 10 }); state.batteryKwh = 60; state.nitro = 40;
    const agent = w.addAgent('rival-01', state);
    const writes = vi.spyOn(agent.body, 'setTranslation');
    w.setAgentInput('rival-01', { throttle: 0.65, brake: 0, steer: 0 });
    run(w, 8, { throttle: 0, brake: 1, steer: 0 });
    expect(agent.body.isDynamic()).toBe(true); expect(agent.state.position.z).toBeGreaterThan(150);
    expect(agent.state.batteryKwh).toBeLessThan(60); expect(writes).not.toHaveBeenCalled();
    expect(w.agentCount).toBe(1); expect(validateVehicleState(agent.state)).toBe(true);
  });
  it('colliding dynamic vehicles exchange momentum and both receive causal damage', async () => {
    const w = await setup(0.39, 100);
    const state = createVehicleState('atlas-v16', { x: 0, y: 0.39, z: 40 });
    const agent = w.addAgent('rival-target', state);
    w.setAgentInput('rival-target', { throttle: 0, brake: 1, steer: 0 });
    run(w, 1.5);
    expect(w.impactCount).toBeGreaterThan(0);
    expect(w.lastImpact?.otherActorId).toBe('rival-target');
    expect(w.state.damage.structure).toBeGreaterThan(0.1); expect(agent.state.damage.structure).toBeGreaterThan(0.1);
    expect(agent.state.position.z).toBeGreaterThan(41); // momentum transfer, not a ghost car.
  });
  it('demotes and promotes a physical agent without losing pose, damage, energy or history-independent state', async () => {
    const w = await setup(); run(w, 1);
    const state = createVehicleState('atlas-v16', { x: 8, y: 0.5, z: 20 }); state.fuelL = 44; state.nitro = 38; state.damage.body = 0.2;
    w.addAgent('rival-migrate', state); w.setAgentInput('rival-migrate', { throttle: 0.5, brake: 0, steer: 0.03 }); run(w, 3);
    const before = structuredClone(w.getAgent('rival-migrate')!.state);
    const preserved = w.removeAgent('rival-migrate')!;
    expect(preserved).toEqual(before); expect(w.getAgent('rival-migrate')).toBeUndefined();
    const restored = w.addAgent('rival-migrate', preserved);
    expect(restored.state).toEqual(preserved); expect(restored.body.translation().z).toBeCloseTo(before.position.z, 4);
    expect(restored.body.linvel().z).not.toBe(0); expect(restored.state.damage.body).toBe(0.2);
    const globalBefore = structuredClone(restored.state.position); w.rebase({ x: 500, y: 0, z: 300 });
    expect(restored.state.position.x).toBeCloseTo(globalBefore.x, 3); expect(restored.state.position.z).toBeCloseTo(globalBefore.z, 3);
  });
  it('enforces entity budgets, stable unique IDs and nonoverlapping spawns', async () => {
    const w = await setup();
    expect(() => w.addAgent('overlap', createVehicleState('atlas-v16', { ...w.state.position }))).toThrow(/overlaps/);
    for (let i = 0; i < w.maxAgents; i++) w.addAgent(`actor-${i}`, createVehicleState('atlas-v16', { x: 20, y: 0.5, z: i * 10 }));
    expect(w.agentCount).toBe(31);
    expect(() => w.addAgent('over-budget', createVehicleState('atlas-v16', { x: 50, y: 0.5, z: 0 }))).toThrow(/budget/);
    expect(() => w.setAgentInput('absent', IDLE_INPUT)).toThrow();
    expect(w.removeAgent('absent')).toBeNull();
  });
  it('restores the full 3D checkpoint orientation and velocity rather than flattening the car', async () => {
    const w = await setup(2);
    w.body.setRotation({ x: Math.sin(0.1), y: 0, z: 0, w: Math.cos(0.1) }, true);
    w.body.setLinvel({ x: 1, y: 2, z: 20 }, true); w.body.setAngvel({ x: 0.1, y: 0.2, z: -0.05 }, true);
    w.step(IDLE_INPUT);
    const before = { rotation: { ...w.body.rotation() }, velocity: { ...w.body.linvel() }, angular: { ...w.body.angvel() } };
    w.setVehicle(structuredClone(w.state));
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(w.body.linvel()[axis]).toBeCloseTo(before.velocity[axis], 5);
      expect(w.body.angvel()[axis]).toBeCloseTo(before.angular[axis], 5);
      expect(w.body.rotation()[axis]).toBeCloseTo(before.rotation[axis], 6);
    }
  });
  it('rejects malformed physical meshes and releases WASM world resources idempotently', async () => {
    const w = await setup();
    expect(() => w.addSurface({ positions: new Float32Array([NaN, 0, 0]), indices: new Uint32Array([0, 1, 2]) })).toThrow();
    w.dispose(); w.dispose(); expect(() => w.step(IDLE_INPUT)).toThrow();
  });
  it.each(['atlas-v16', 'police-interceptor', 'traffic-sedan'])('lets %s slide on with its floor on the pavement, not stop dead at the seam of two triangles', async id => {
    // A road that ends at 5.5 m, in lengths of 12 m with a slight rise and fall, and the car half over its edge: its floor lies on the pavement.
    const positions: number[] = [], indices: number[] = [];
    for (let i = 0; i <= 60; i++) { const y = .02 * Math.sin(i * 1.7); positions.push(-5.5, y, i * 12, 5.5, y + .08, i * 12); if (i < 60) indices.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3); }
    const road = { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
    for (const speed of [30, 60]) for (const x of [4.6, 5.2, 5.4]) for (const y of [.55, .8]) {
      const state = createVehicleState(id, { x, y, z: 23 }); state.speedMps = speed;
      const w = await PhysicsWorld.create(road, null, state); let before = speed, worst = 0;
      for (let n = 0; n < 300; n++) { w.step(IDLE_INPUT); const v = w.body.linvel(), now = Math.hypot(v.x, v.z); worst = Math.max(worst, before - now); before = now; }
      expect(worst, `${speed} m/s, ${x} m from the middle, dropped from ${y} m`).toBeLessThan(5); w.dispose();
    }
  });
  it('still stops a car at a wall, from either side', async () => {
    for (const [z, heading] of [[0, 0], [80, Math.PI]] as const) {
      const state = createVehicleState('atlas-v16', { x: 0, y: .7, z }); state.heading = heading; state.speedMps = 30;
      const w = await PhysicsWorld.create(flat, null, state); owned.push(w);
      w.addSurface({ positions: new Float32Array([-20, 0, 40, 20, 0, 40, -20, 3, 40, 20, 3, 40]), indices: new Uint32Array([0, 1, 2, 2, 1, 3]) });
      run(w, 3); expect(Math.abs(w.body.translation().z - z)).toBeLessThan(40);
    }
  });
});

it('G03 keeps the chassis above terrain across a narrow split and respects tunnel cover',async()=>{
  const state=createVehicleState('atlas-v16',{x:0,y:-1,z:0});
  const world=await PhysicsWorld.create(null,null,state);owned.push(world);
  for(const side of [-1,1]){
    const a=side*.4,b=side*8;
    world.addSurface({positions:Float32Array.of(a,0,-8,b,0,-8,a,0,8,b,0,8),indices:flat.indices},undefined,true);
  }
  world.step(IDLE_INPUT,{},VEHICLE_FIXED_DT,true);
  expect(state.position.y).toBeLessThan(0);
  world.step(IDLE_INPUT);
  expect(state.position.y).toBeGreaterThan(0);
  world.rebase({x:80,y:10,z:30});
  run(world,.3);
  expect(state.position.y).toBeGreaterThan(0);
});

it('G03 leaves a car on the road where a hillside loads over it, and still lifts one that is under the ground',async()=>{
  const w=await setup(.7,60);run(w,1);const rideY=w.state.position.y;
  const hill=(y:number)=>({positions:Float32Array.from(flat.positions,(value,i)=>i%3===1?y:value),indices:flat.indices});
  const over=w.addSurface(hill(30),undefined,true);run(w,1);
  expect(w.state.position.y).toBeCloseTo(rideY,1);expect(w.impactCount).toBe(0);
  w.removeSurface(over);
  // The same ground over a car with no road under its wheels.
  const state=createVehicleState('atlas-v16',{x:0,y:20,z:0}),falling=await PhysicsWorld.create(null,null,state);owned.push(falling);
  falling.addSurface(hill(30),undefined,true);run(falling,.5);
  expect(state.position.y).toBeGreaterThan(30);
});
