// Headless Rapier fixture (production PhysicsWorld, synthetic flat plane). G07.05/G07.06/G08.01.
import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { DriveDirection } from '../src/app/drive-direction';
import { createVehicleState, IDLE_INPUT, REVERSE_MAX_MPS, VEHICLE_FIXED_DT, VEHICLES } from '../src/vehicles';
import type { VehicleInput } from '../src/vehicles';

const flat = {
  positions: new Float32Array([-2000, 0, -2000, 2000, 0, -2000, -2000, 0, 6000, 2000, 0, 6000]),
  indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
};
const owned: PhysicsWorld[] = [];
afterEach(() => { for (const w of owned) w.dispose(); owned.length = 0; });
async function world(car: string, speed = 0) {
  const state = createVehicleState(car, { x: 0, y: 0.7, z: 0 }); state.speedMps = speed;
  const w = await PhysicsWorld.create(flat, null, state); owned.push(w); return w;
}
function run(w: PhysicsWorld, seconds: number, input: VehicleInput | ((t: number) => VehicleInput)) {
  const steps = Math.round(seconds / VEHICLE_FIXED_DT);
  for (let n = 0; n < steps; n++) w.step(typeof input === 'function' ? input(n * VEHICLE_FIXED_DT) : input);
}
const full: VehicleInput = { throttle: 1, brake: 0, steer: 0 };

describe('nitro on the production Rapier chassis', () => {
  for (const car of ['atlas-v16', 'northstar-rs', 'aurora-e']) {
    it(`${car}: holding nitro adds measurable acceleration, drains while held and refills after release`, async () => {
      const plain = await world(car, 45), boosted = await world(car, 45);
      run(plain, 1, full); run(boosted, 1, full);
      expect(boosted.state.speedMps).toBeCloseTo(plain.state.speedMps, 6);
      const start = plain.state.speedMps, reserve = boosted.state.nitro;
      run(plain, 2, full); run(boosted, 2, { ...full, nitro: true });
      const plainGain = plain.state.speedMps - start, boostGain = boosted.state.speedMps - start;
      // At highway speed the car is power-limited, so nitro's extra power is felt directly.
      expect(boostGain).toBeGreaterThan(plainGain * 1.3);
      expect(boostGain - plainGain).toBeGreaterThan(1.5);
      expect(boosted.state.nitroActive).toBe(true);
      expect(boosted.state.nitro).toBeCloseTo(reserve - 16, 0);
      // Release: boost stops at once and the reserve refills while inactive.
      run(boosted, VEHICLE_FIXED_DT, full);
      expect(boosted.state.nitroActive).toBe(false);
      const drained = boosted.state.nitro;
      run(boosted, 2, full);
      expect(boosted.state.nitro).toBeCloseTo(Math.min(100, drained + 8), 0);
    });
  }
  it('runs dry, cools down for four seconds, then refills', async () => {
    const w = await world('atlas-v16', 20); w.state.nitro = 12;
    run(w, 1.6, { ...full, nitro: true });
    expect(w.state.nitro).toBe(0); expect(w.state.nitroActive).toBe(false);
    expect(w.state.nitroCooldownS).toBeGreaterThan(3);
    run(w, 3, { ...full, nitro: true });
    expect(w.state.nitro).toBe(0);
    run(w, 3, full);
    expect(w.state.nitroCooldownS).toBe(0); expect(w.state.nitro).toBeGreaterThan(5);
  });
});

describe('nitro across the whole roster', () => {
  it('adds acceleration on every car once the tyres are not the limit, and never takes any away', async () => {
    const ratios: number[] = [];
    for (const def of VEHICLES) {
      const gains: number[] = [];
      for (const nitro of [false, true]) {
        const w = await world(def.id, 60); run(w, 1, full);
        const start = w.state.speedMps; run(w, 1, { ...full, nitro }); gains.push(w.state.speedMps - start);
      }
      expect(gains[1]!, def.id).toBeGreaterThan(gains[0]! * 1.05);
      ratios.push(gains[1]! / gains[0]!);
    }
    // Most cars gain well over a third more acceleration; the grip-limited AWD
    // hypercars gain less because their tyres, not their engines, set the limit.
    ratios.sort((a, b) => a - b);
    expect(ratios[Math.floor(ratios.length / 2)]!).toBeGreaterThan(1.4);
  });
});

describe('brake-to-reverse on the production Rapier chassis', () => {
  it('holding brake at a standstill backs the car up at a bounded speed, and accelerate drives forward again', async () => {
    const w = await world('atlas-v16'); run(w, 1.5, IDLE_INPUT);
    const direction = new DriveDirection();
    const drive = (seconds: number, pedals: { throttle: number; brake: number }, steer = 0) => run(w, seconds, () => ({ ...direction.apply(pedals, w.state.speedMps, VEHICLE_FIXED_DT), steer }));
    drive(0.2, { throttle: 0, brake: 1 });
    expect(direction.reverse).toBe(false); expect(Math.abs(w.state.speedMps)).toBeLessThan(0.1);
    drive(6, { throttle: 0, brake: 1 });
    expect(direction.reverse).toBe(true);
    expect(w.state.speedMps).toBeLessThan(-REVERSE_MAX_MPS + 1.5);
    expect(w.state.speedMps).toBeGreaterThan(-REVERSE_MAX_MPS - 0.5);
    // Steering right while reversing swings the nose left, like a real car.
    const heading = w.state.heading;
    drive(1.5, { throttle: 0, brake: 1 }, 0.6);
    const turned = Math.atan2(Math.sin(w.state.heading - heading), Math.cos(w.state.heading - heading));
    expect(turned).toBeLessThan(-0.1);
    expect(Math.abs(w.state.yawRate)).toBeLessThan(1.5);
    // Accelerate first brakes the backward motion, then selects drive.
    drive(4, { throttle: 1, brake: 0 });
    expect(direction.reverse).toBe(false);
    expect(w.state.speedMps).toBeGreaterThan(5);
  });
  it('braking while rolling forward only brakes; it never jumps into reverse', async () => {
    const w = await world('atlas-v16', 20); const direction = new DriveDirection();
    run(w, 0.5, () => ({ ...direction.apply({ throttle: 0, brake: 1 }, w.state.speedMps, VEHICLE_FIXED_DT), steer: 0 }));
    expect(direction.reverse).toBe(false); expect(w.state.speedMps).toBeGreaterThan(5);
  });
});

describe('drive grip telemetry for the nitro gauge', () => {
  it('reports grip-limited drive for a traction-limited launch and not for a power-limited cruise', async () => {
    const launch = await world('boreal-absolut', 3), cruise = await world('aurora-e', 40);
    // Settle on the suspension first: airborne wheels deliver no drive at all.
    run(launch, 0.5, { throttle: 0, brake: 1, steer: 0 }); run(cruise, 1, full);
    let launchLimited = 0, cruiseLimited = 0;
    for (let n = 0; n < 120; n++) {
      if (launch.step({ ...full, nitro: true }).driveGripLimited) launchLimited++;
      // The first second of boost squats the chassis (a real, brief grip limit); count the steady part.
      if (cruise.step({ ...full, nitro: true }).driveGripLimited && n >= 60) cruiseLimited++;
    }
    expect(launchLimited).toBeGreaterThan(90);
    expect(cruiseLimited).toBeLessThan(10);
  });
});
