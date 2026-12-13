import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { RolloverWatch } from '../src/app/rollover-watch';
import {
  applyCollision, crashTotalsCar, createVehicleState, damageTotalsCar, IDLE_INPUT, limpFactors, LIMP_POWER_FLOOR,
  OVERHEAT_DAMAGE_CAP, stepVehicle, TOTALLING_DELTA_V_MPS, TOTALLING_ROLLOVER_SPEED_MPS, updateTotalled, VEHICLES, VEHICLE_FIXED_DT, WHEEL_IDS,
} from '../src/vehicles';
import type { VehicleState } from '../src/vehicles';

const flat = {
  positions: new Float32Array([-1000, 0, -1000, 1000, 0, -1000, -1000, 0, 5000, 1000, 0, 5000]),
  indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
};
const owned: PhysicsWorld[] = [];
afterEach(() => { for (const w of owned) w.dispose(); owned.length = 0; });

/** As bad as damage gets without totalling: everything at 100 % except the powertrain at 99 %. */
function wreckButNotTotalled(state: VehicleState): void {
  const d = state.damage;
  d.structure = 1; d.body = 1; d.powertrain = 0.99; d.cooling = 1; d.brakes = 1; d.aero = 1; d.suspension = 1;
  for (const id of WHEEL_IDS) d.wheels[id] = 1;
}
function drive(state: VehicleState, seconds: number, throttle = 1): void {
  for (let n = 0; n < Math.round(seconds / VEHICLE_FIXED_DT); n++) stepVehicle(state, { throttle, brake: 0, steer: 0 });
}

describe('G06/G07 limp-on damage: a damaged car keeps driving', () => {
  it('every factor has a floor, so the worst sub-total damage still leaves power, grip, steering and brakes', () => {
    const s = createVehicleState('atlas-v16'); wreckButNotTotalled(s);
    const limp = limpFactors(s.damage, 170);
    expect(limp.power).toBeGreaterThanOrEqual(LIMP_POWER_FLOOR);
    expect(limp.grip).toBeGreaterThanOrEqual(0.6); expect(limp.cornering).toBeGreaterThanOrEqual(0.5);
    expect(limp.brakes).toBeGreaterThanOrEqual(0.45); expect(limp.topSpeed).toBeGreaterThanOrEqual(0.6);
    expect(limp.steerRate).toBeGreaterThanOrEqual(0.6);
    // Undamaged and cool: no effect at all, so normal driving is unchanged.
    expect(limpFactors(createVehicleState('atlas-v16').damage)).toEqual({ power: 1, topSpeed: 1, grip: 1, cornering: 1, steerRate: 1, brakes: 1, pullRad: 0, vibrationRad: 0 });
  });

  it.each(VEHICLES.map(v => v.id))('%s with maximum sub-total damage still accelerates from rest under its own power', id => {
    const s = createVehicleState(id); wreckButNotTotalled(s);
    expect(s.destroyed).toBe(false);
    drive(s, 20);
    expect(s.destroyed).toBe(false);
    expect(s.speedMps).toBeGreaterThan(15); // over 54 km/h within 20 s
  });

  it('damage pulls the car towards a damaged wheel and makes it slower than an undamaged one', () => {
    const fresh = createVehicleState('northstar-rs'), hurt = createVehicleState('northstar-rs');
    hurt.damage.wheels.frontLeft = 0.8; hurt.damage.wheels.rearLeft = 0.8; hurt.damage.powertrain = 0.6;
    drive(fresh, 10); drive(hurt, 10);
    expect(hurt.speedMps).toBeLessThan(fresh.speedMps * 0.9);
    expect(hurt.speedMps).toBeGreaterThan(10);
    expect(limpFactors(hurt.damage).pullRad).toBeLessThan(0); // pulls left, towards the dragging wheels
  });

  it('overheating is limp mode: power drops but the car is never written off', () => {
    const s = createVehicleState('atlas-v16');
    s.damage.cooling = 1; s.damage.powertrain = 0.3; s.temperatureC = 170;
    expect(limpFactors(s.damage, 170).power).toBeLessThan(limpFactors(s.damage, 90).power);
    drive(s, 240);
    expect(s.destroyed).toBe(false);
    expect(s.damage.powertrain).toBeLessThanOrEqual(OVERHEAT_DAMAGE_CAP + 1e-9);
    expect(s.speedMps).toBeGreaterThan(15);
  });
});

describe('G06/G07 totalled: the single definition', () => {
  it('one crash totals the car only at 115.2 km/h of velocity change or a roll-over from 108 km/h', () => {
    expect(TOTALLING_DELTA_V_MPS).toBe(32); expect(TOTALLING_ROLLOVER_SPEED_MPS).toBe(30);
    expect(crashTotalsCar({ deltaVMps: 31.9 })).toBeNull();
    expect(crashTotalsCar({ deltaVMps: 32 })).toBe('violent-crash');
    expect(crashTotalsCar({ deltaVMps: 0, rollOver: true, rollOverSpeedMps: 29.9 })).toBeNull();
    expect(crashTotalsCar({ deltaVMps: 0, rollOver: true, rollOverSpeedMps: 30 })).toBe('high-speed-rollover');
  });

  it('accumulated damage totals the car only with structure and powertrain both at 100 %', () => {
    const s = createVehicleState('atlas-v16'); wreckButNotTotalled(s);
    expect(damageTotalsCar(s.damage)).toBe(false); expect(updateTotalled(s)).toBeNull();
    s.damage.powertrain = 1;
    expect(updateTotalled(s)).toBe('accumulated-damage'); expect(s.destroyed).toBe(true);
    // Never un-totals: only a checkpoint restore brings the car back.
    s.damage.powertrain = 0; expect(updateTotalled(s)).toBeNull(); expect(s.destroyed).toBe(true);
  });

  it('several 72 km/h knocks wreck the structure but the car limps on until the powertrain is gone too', () => {
    const s = createVehicleState('atlas-v16');
    for (let n = 0; n < 6; n++) applyCollision(s, { deltaVMps: 20, side: n % 2 ? 'left' : 'front' });
    expect(s.damage.structure).toBe(1); expect(s.damage.powertrain).toBeLessThan(1); expect(s.destroyed).toBe(false);
    for (let n = 0; n < 6; n++) applyCollision(s, { deltaVMps: 20, side: 'front' });
    expect(s.destroyed).toBe(true);
    const r = createVehicleState('atlas-v16');
    for (let n = 0; n < 12; n++) applyCollision(r, { deltaVMps: 20, side: 'rear' });
    expect(r.damage.structure).toBe(1); expect(r.damage.powertrain).toBe(1); expect(r.destroyed).toBe(true);
  });

  it('a roll-over watch reports the speed the car had before it went over, once per roll', () => {
    const watch = new RolloverWatch();
    expect(watch.update(1, 25)).toBeNull(); expect(watch.update(0.4, 18)).toBeNull();
    expect(watch.update(0.1, 10)).toBe(25); expect(watch.update(-0.9, 5)).toBeNull();
    expect(watch.update(1, 0)).toBeNull(); expect(watch.update(0.1, 0)).toBe(0);
  });
});

describe('G06/G07 real Rapier wall hits (synthetic flat fixture)', () => {
  async function wallHit(kmh: number) {
    const s = createVehicleState('atlas-v16', { x: 0, y: 0.39, z: 0 }); s.speedMps = kmh / 3.6;
    const w = await PhysicsWorld.create(flat, null, s); owned.push(w);
    w.addBoxObstacle({ x: 0, y: 2, z: 30 }, { x: 50, y: 2, z: 0.5 });
    for (let n = 0; n < 360; n++) w.step(IDLE_INPUT);
    return w;
  }
  it('a 60 km/h head-on into a wall is a front impact near 60 km/h of velocity change, and the car drives away', async () => {
    const w = await wallHit(60);
    expect(w.lastImpact?.side).toBe('front');
    expect(w.peakImpactDeltaVMps).toBeGreaterThan(14); expect(w.peakImpactDeltaVMps).toBeLessThan(20);
    expect(w.state.destroyed).toBe(false); expect(w.state.damage.structure).toBeGreaterThan(0.1);
    // Back away from the wall under its own power.
    for (let n = 0; n < 360; n++) w.step({ throttle: 1, brake: 0, steer: 0, reverse: true });
    expect(w.state.speedMps).toBeLessThan(-3);
  });
  it('a 95 km/h head-on causes serious repairable damage', async () => {
    const w = await wallHit(95);
    expect(w.peakImpactDeltaVMps).toBeGreaterThan(25);
    expect(w.state.damage.structure).toBeGreaterThan(.4);
    expect(w.state.destroyed).toBe(false);
  });
  it('a 140 km/h head-on is a write-off and the physics flags the totalling impact', async () => {
    const w = await wallHit(140);
    expect(w.peakImpactDeltaVMps).toBeGreaterThanOrEqual(TOTALLING_DELTA_V_MPS);
    expect(w.state.destroyed).toBe(true);
    expect(w.lastImpact?.totalled).toBe('violent-crash');
  });
});
