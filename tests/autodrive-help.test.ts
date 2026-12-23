import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { AUTODRIVE_HELP, createVehicleState, getVehicleDefinition, helpedDefinition, nextAutodriveHelp, VEHICLES, VEHICLE_FIXED_DT as dt } from '../src/vehicles';
import type { VehicleInput, VehicleState } from '../src/vehicles';

// G06 Physics, G08 Controls: the autopilot's extra grip, and the player's own car without it. The flat ground is a test fixture.
const flat = { positions: new Float32Array([-1000, 0, -1000, 1000, 0, -1000, -1000, 0, 9000, 1000, 0, 9000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const worlds: PhysicsWorld[] = [];
afterEach(() => worlds.splice(0).forEach(world => world.dispose()));
const pedals = (input: Partial<VehicleInput> = {}): VehicleInput => ({ throttle: 0, brake: 0, steer: 0, performanceMode: true, ...input });
async function car(id = 'atlas-v16', speedMps = 0): Promise<{ world: PhysicsWorld; state: VehicleState }> {
  const def = getVehicleDefinition(id), state = createVehicleState(id, { x: 0, y: def.cogHeightM, z: 0 });
  state.speedMps = speedMps; if (speedMps) { state.gear = def.gearRatios.length; state.engineRpm = def.idleRpm * 3; } state.assists.steering = false;
  const world = await PhysicsWorld.create(flat, null, state); worlds.push(world); return { world, state };
}

describe('the autopilot\'s extra grip', () => {
  it('is the car\'s own definition, untouched, for a player', () => {
    for (const { id } of VEHICLES) {
      const def = getVehicleDefinition(id), before = structuredClone(def);
      for (const none of [0, undefined, Number.NaN, -1]) expect(helpedDefinition(def, none)).toBe(def);
      const full = helpedDefinition(def, 1);
      expect(full.tyreGrip).toBeCloseTo(def.tyreGrip * AUTODRIVE_HELP.grip, 9); expect(full.downforceAreaM2).toBeCloseTo(def.downforceAreaM2 + AUTODRIVE_HELP.downforceAreaM2, 9);
      expect(helpedDefinition(def, 1)).toBe(full); expect(getVehicleDefinition(id)).toEqual(before);
      // No more power, no more top speed and no less weight.
      expect(full).toMatchObject({ peakPowerW: def.peakPowerW, peakTorqueNm: def.peakTorqueNm, boostedEnvelopeMps: def.boostedEnvelopeMps, massKg: def.massKg, dragAreaM2: def.dragAreaM2 });
    }
  });
  it('comes in within a second and fades out slowly, never in a step', () => {
    let share = 0, t = 0; for (; share < 1; t += dt) { const next = nextAutodriveHelp(share, true, dt); expect(next - share).toBeLessThan(.01); share = next; }
    expect(t).toBeCloseTo(AUTODRIVE_HELP.riseS, 1);
    for (t = 0; share > 0; t += dt) { const next = nextAutodriveHelp(share, false, dt); expect(share - next).toBeLessThan(.01); share = next; }
    expect(t).toBeCloseTo(AUTODRIVE_HELP.fadeS, 1); expect(nextAutodriveHelp(0, false, dt)).toBe(0);
  });
  it('leaves nothing behind: once faded, the car moves exactly as one that never had it', async () => {
    const drive = (t: number) => pedals({ throttle: .7, steer: .1 * Math.sin(t * 2) });
    const { world, state } = await car('northstar-rs', 60); let share = 1;
    for (let t = 0; t < AUTODRIVE_HELP.fadeS + 1; t += dt) { world.step(drive(t), { autodriveHelp: share }); share = nextAutodriveHelp(share, false, dt); }
    expect(share).toBe(0); expect(JSON.stringify(state)).not.toMatch(/help/i);
    // The same state in two fresh worlds, one told "no help" and one not told anything.
    const a = structuredClone(state), b = structuredClone(state), first = await PhysicsWorld.create(flat, null, a), second = await PhysicsWorld.create(flat, null, b); worlds.push(first, second);
    for (let t = 0; t < 3; t += dt) { first.step(drive(t), { autodriveHelp: share }); second.step(drive(t)); }
    expect(a).toEqual(b);
  });
  it('corners harder than the car\'s own tyres can, and keeps its ride height standing still', async () => {
    const turn = async (help: number) => { const { world, state } = await car('atlas-v16', 80); let most = 0; for (let t = 0; t < 1.5; t += dt) { world.step(pedals({ throttle: .4, steer: .25 }), { autodriveHelp: help }); most = Math.max(most, Math.abs(state.yawRate * state.speedMps) / 9.81); } return most; };
    const own = await turn(0), helped = await turn(1); expect(helped).toBeGreaterThan(own * 1.5);
    const stand = async (help: number) => { const { world, state } = await car(); for (let t = 0; t < 2; t += dt) world.step(pedals({ brake: 1 }), { autodriveHelp: help }); return state; };
    const still = await stand(0), stiff = await stand(1);
    expect(stiff.position.y).toBeCloseTo(still.position.y, 2);
    // The wheels are drawn from this, so they must sit where the player's do.
    for (const wheel of ['frontLeft', 'frontRight', 'rearLeft', 'rearRight'] as const) expect(stiff.wheels[wheel].compressionM).toBeCloseTo(still.wheels[wheel].compressionM, 2);
  });
  it.each(VEHICLES.map(v => v.id))('hands %s back at 390 km/h without upsetting it', async id => {
    const { world, state } = await car(id, 108); let share = 1, worstYaw = 0, light = 0;
    for (let t = 0; t < 1; t += dt) world.step(pedals({ throttle: .5 }), { autodriveHelp: share });
    for (let t = 0; t < AUTODRIVE_HELP.fadeS + 2; t += dt) {
      share = nextAutodriveHelp(share, false, dt); world.step(pedals(), { autodriveHelp: share });
      worstYaw = Math.max(worstYaw, Math.abs(state.yawRate)); if (Object.values(state.wheels).some(wheel => !wheel.grounded)) light += dt;
    }
    expect(world.impactCount).toBe(0); expect(worstYaw).toBeLessThan(.05); expect(light).toBe(0); expect(state.speedMps).toBeGreaterThan(40);
  });
  it('is never given to a rival', async () => {
    const { world } = await car('atlas-v16', 50), rival = createVehicleState('atlas-v16', { x: 8, y: getVehicleDefinition('atlas-v16').cogHeightM, z: 0 }), alone = structuredClone(rival);
    rival.speedMps = alone.speedMps = 50; const other = await PhysicsWorld.create(flat, null, createVehicleState('atlas-v16', { x: -40, y: 1, z: 0 })); worlds.push(other);
    const a = world.addAgent('rival', rival), b = other.addAgent('rival', alone);
    for (let t = 0; t < 2; t += dt) { for (const w of [world, other]) w.setAgentInput('rival', pedals({ throttle: .5, steer: .2 }), {}); world.step(pedals(), { autodriveHelp: 1 }); other.step(pedals()); }
    expect(a.state.speedMps).toBeCloseTo(b.state.speedMps, 3); expect(a.state.yawRate).toBeCloseTo(b.state.yawRate, 3);
  });
});
