import { describe, expect, it } from 'vitest';
import { applyCollision, createVehicleState, getVehicleDefinition, GRAVITY, IDLE_INPUT, isStockTuning, repairVehicle, requestService, sanitizeTuning, stepVehicle, validateVehicleState, VEHICLES, VEHICLE_FIXED_DT, WHEEL_IDS } from '../src/vehicles';
import type { VehicleEnvironment, VehicleInput, VehicleState } from '../src/vehicles';
const drive = (state: VehicleState, seconds: number, input: VehicleInput = { throttle: 1, brake: 0, steer: 0, performanceMode: true }, env: VehicleEnvironment = {}) => {
  let telemetry;
  for (let i = 0; i < Math.round(seconds / VEHICLE_FIXED_DT); i++) telemetry = stepVehicle(state, input, env);
  return telemetry!;
};

describe('vehicle definitions and persistence invariants (G05/G12/G27)', () => {
  it('exposes ten unique cars including two electric cars with source and uncertainty fields', () => {
    expect(VEHICLES).toHaveLength(10);
    expect(new Set(VEHICLES.map(v => v.id)).size).toBe(10);
    expect(VEHICLES.filter(v => v.propulsion === 'electric').length).toBeGreaterThanOrEqual(2);
    for (const def of VEHICLES) {
      expect(def.reference.sources.length).toBeGreaterThan(0);
      expect(def.boostedEnvelopeMps).toBeGreaterThan(def.stockTopSpeedMps);
      expect(validateVehicleState(createVehicleState(def))).toBe(true);
    }
  });
  it('separates customer limiters, measurements and unverified top-speed estimates', () => {
    expect(getVehicleDefinition('aurora-e').reference.customerLimiterKmh).toBe(352);
    expect(getVehicleDefinition('aurora-e').reference.measuredTopSpeedKmh).toBe(412);
    expect(getVehicleDefinition('boreal-absolut').reference.measuredTopSpeedKmh).toBeNull();
    expect(() => getVehicleDefinition('unavailable')).toThrow();
  });
  it('rejects corrupt state, invalid resource amounts, bad gear and unsafe tuning', () => {
    const s = createVehicleState(VEHICLES[0]!);
    s.position.x = Number.NaN; expect(validateVehicleState(s)).toBe(false);
    s.position.x = 0; s.fuelL = -1; expect(validateVehicleState(s)).toBe(false);
    s.fuelL = 50; s.gear = 99; expect(validateVehicleState(s)).toBe(false);
    s.gear = 1; s.tuning.power = 5; expect(validateVehicleState(s)).toBe(false);
  });
  it('rejects incomplete nested damage, assist and service data from an imported save', () => {
    const a = createVehicleState('atlas-v16'); Reflect.deleteProperty(a.damage.wheels, 'frontLeft'); expect(validateVehicleState(a)).toBe(false);
    const b = createVehicleState('atlas-v16'); Reflect.deleteProperty(b.assists, 'abs'); expect(validateVehicleState(b)).toBe(false);
    const c = createVehicleState('atlas-v16'); c.service.phaseTimeS = NaN; expect(validateVehicleState(c)).toBe(false);
    const d = createVehicleState('atlas-v16'); d.cosmetics.paint = 'url(https://example.invalid)'; expect(validateVehicleState(d)).toBe(false);
  });
  it('bounds all in-game tuning and preserves stock reset semantics', () => {
    const s = createVehicleState('atlas-v16');
    expect(isStockTuning(s.tuning)).toBe(true);
    expect(sanitizeTuning({ power: 500, finalDrive: -10, aero: NaN })).toMatchObject({ power: 1.12, finalDrive: 0.85, aero: 1 });
  });
});

describe('force integration and controls (G06/G08)', () => {
  it('all vehicles accelerate, brake to rest and remain numerically finite', () => {
    for (const def of VEHICLES) {
      const s = createVehicleState(def);
      drive(s, 10);
      expect(s.speedMps, def.id).toBeGreaterThan(35);
      expect(s.position.z).toBeGreaterThan(150);
      expect(s.fuelL).toBeGreaterThanOrEqual(0);
      drive(s, 20, { throttle: 0, brake: 1, steer: 0 });
      expect(Math.abs(s.speedMps)).toBeLessThan(0.3);
      expect(validateVehicleState(s)).toBe(true);
    }
  });
  it('does not accelerate while idle on a level road and rejects dangerous dt/NaN motion', () => {
    const s = createVehicleState('atlas-v16'); drive(s, 5, IDLE_INPUT);
    expect(s.speedMps).toBe(0); expect(s.position.z).toBe(0);
    expect(() => stepVehicle(s, IDLE_INPUT, {}, 1)).toThrow();
    expect(() => stepVehicle(s, IDLE_INPUT, { externalMotion: { position: { x: NaN, y: 0, z: 0 }, heading: 0, speedMps: 0, lateralSpeedMps: 0, yawRate: 0 } })).toThrow();
  });
  it('force-only mode leaves the externally supplied chassis transform untouched', () => {
    const s = createVehicleState('atlas-v16');
    const m = { position: { x: 20, y: 3, z: 45 }, heading: 0.2, speedMps: 40, lateralSpeedMps: 0.5, yawRate: 0.01 };
    const t = stepVehicle(s, { throttle: 1, brake: 0, steer: 0 }, { integrateMotion: false, externalMotion: m });
    expect(s.position).toEqual(m.position); expect(s.speedMps).toBe(40); expect(s.heading).toBe(0.2);
    expect(t.driveForceN).toBeGreaterThan(0); expect(t.wheelForces).toHaveLength(4);
  });
  it('exhibits squared aero drag and physical grade effects', () => {
    const low = createVehicleState('atlas-v16'); low.speedMps = 30;
    const high = createVehicleState('atlas-v16'); high.speedMps = 60;
    const a = stepVehicle(low, IDLE_INPUT, { integrateMotion: false });
    const b = stepVehicle(high, IDLE_INPUT, { integrateMotion: false });
    expect(b.dragForceN / a.dragForceN).toBeCloseTo(4, 8);
    const up = createVehicleState('atlas-v16'); const down = createVehicleState('atlas-v16');
    up.speedMps = down.speedMps = 20;
    drive(up, 3, IDLE_INPUT, { gradeRad: 0.05 }); drive(down, 3, IDLE_INPUT, { gradeRad: -0.05 });
    expect(down.speedMps).toBeGreaterThan(up.speedMps);
  });
  it('balances static wheel support against weight and prevents drive without contact', () => {
    const s = createVehicleState('atlas-v16');
    const t = stepVehicle(s, IDLE_INPUT, { integrateMotion: false });
    expect(t.wheelForces.reduce((n, w) => n + w.forceLocalN.y, 0)).toBeCloseTo(getVehicleDefinition(s.definitionId).massKg * GRAVITY, 4);
    const air = stepVehicle(s, { throttle: 1, brake: 0, steer: 1 }, { grounded: false, integrateMotion: false });
    expect(air.driveForceN).toBe(0); expect(air.wheelForces.every(w => !w.grounded && w.forceLocalN.y === 0)).toBe(true);
  });
  it('unloaded wheels receive no phantom tire force and wheel forces balance chassis force', () => {
    const s = createVehicleState('atlas-v16'); s.speedMps = 25; s.gear = 3;
    const env: VehicleEnvironment = { integrateMotion: false, wheelContacts: { frontLeft: { grounded: false, compressionM: 0, compressionVelocityMps: 0 } } };
    const t = stepVehicle(s, { throttle: 0.5, brake: 0, steer: 0.2 }, env);
    expect(t.wheelForces[0]!.forceLocalN).toEqual({ x: 0, y: 0, z: 0 });
    const wheelLongitudinal = t.wheelForces.reduce((sum, w) => sum + w.forceLocalN.z, 0);
    expect(wheelLongitudinal - t.dragForceN).toBeCloseTo(t.longitudinalForceN, 7);
    expect(t.wheelForces.reduce((sum, w) => sum + w.forceLocalN.x, 0)).toBeCloseTo(t.lateralForceN, 7);
  });
  it('positive steering turns towards local +x, remains stable and loses grip when wet', () => {
    const dry = createVehicleState('atlas-v16'); drive(dry, 4);
    const wet = structuredClone(dry);
    drive(dry, 2, { throttle: 0.1, brake: 0, steer: 0.3 }, { grip: 1 });
    drive(wet, 2, { throttle: 0.1, brake: 0, steer: 0.3 }, { grip: 0.35 });
    expect(dry.position.x).toBeGreaterThan(0); expect(dry.heading).toBeGreaterThan(0);
    expect(validateVehicleState(dry)).toBe(true); expect(validateVehicleState(wet)).toBe(true);
    expect(Math.abs(dry.lateralAccelerationMps2)).toBeGreaterThan(Math.abs(wet.lateralAccelerationMps2));
  });
  it('frame schedules cannot alter a fixed number of identical simulation steps', () => {
    const a = createVehicleState('atlas-v16'); const b = createVehicleState('atlas-v16');
    for (let frame = 0; frame < 300; frame++) for (let tick = 0; tick < 4; tick++) stepVehicle(a, { throttle: 0.65, brake: 0, steer: 0.1 });
    for (let frame = 0; frame < 1200; frame++) stepVehicle(b, { throttle: 0.65, brake: 0, steer: 0.1 });
    expect(a).toEqual(b);
  });
  it('manual shifts are bounded and reject an overrevving downshift', () => {
    const s = createVehicleState('atlas-v16'); s.assists.automaticGearbox = false;
    stepVehicle(s, { ...IDLE_INPUT, shiftUp: true }); expect(s.gear).toBe(2);
    s.shiftCooldownS = 0; s.gear = 7; s.speedMps = 120;
    stepVehicle(s, { ...IDLE_INPUT, shiftDown: true }); expect(s.gear).toBe(7);
  });
  it('cruise settles near a selected target and brake input cancels it', () => {
    const s = createVehicleState('atlas-v16'); s.speedMps = 25; s.cruiseTargetMps = 25; s.cruiseActive = true;
    drive(s, 35, IDLE_INPUT); expect(s.speedMps).toBeCloseTo(25, 0);
    stepVehicle(s, { throttle: 0, brake: 0.5, steer: 0 }); expect(s.cruiseActive).toBe(false);
  });
});

describe('resource conservation, boost and limiter (G07)', () => {
  it('fuel and electric energy decrease under traction, never become negative, and empty cars cannot drive', () => {
    for (const id of ['atlas-v16', 'aurora-e']) {
      const s = createVehicleState(id); const before = s.fuelL + s.batteryKwh;
      drive(s, 10); expect(s.fuelL + s.batteryKwh).toBeLessThan(before);
      s.fuelL = 0; s.batteryKwh = 0; s.speedMps = 0;
      const t = drive(s, 2); expect(t.driveForceN).toBe(0);
      expect(s.fuelL).toBe(0); expect(s.batteryKwh).toBe(0);
    }
  });
  it('regen increases EV stored energy only while removing kinetic energy and caps at capacity', () => {
    const s = createVehicleState('aurora-e'), capacity = getVehicleDefinition(s.definitionId).batteryCapacityKwh;
    s.speedMps = 40; s.batteryKwh = capacity * .83;
    const before = s.batteryKwh; const kinetic = 0.5 * getVehicleDefinition(s.definitionId).massKg * 40 ** 2;
    drive(s, 3, { throttle: 0, brake: 0.5, steer: 0 });
    expect(s.batteryKwh).toBeGreaterThan(before);
    expect(s.energyRegeneratedKwh * 3600000).toBeLessThan(kinetic);
    s.batteryKwh = capacity; drive(s, 1, { throttle: 0, brake: 1, steer: 0 });
    expect(s.batteryKwh).toBeLessThanOrEqual(capacity);
  });
  it('boost adds force, drains reserve, recovers only while inactive and is bounded', () => {
    const a = createVehicleState('atlas-v16'); a.speedMps = 90; a.gear = 6;
    const b = structuredClone(a);
    const normal = stepVehicle(a, { throttle: 1, brake: 0, steer: 0, performanceMode: true }, { integrateMotion: false });
    const boosted = stepVehicle(b, { throttle: 1, brake: 0, steer: 0, performanceMode: true, nitro: true }, { integrateMotion: false });
    expect(boosted.driveForceN).toBeGreaterThan(normal.driveForceN);
    expect(b.nitro).toBeLessThan(100); const reserve = b.nitro;
    drive(b, 1, IDLE_INPUT); expect(b.nitro).toBeGreaterThan(reserve); expect(b.nitro).toBeLessThanOrEqual(100);
  });
  it('a depleted held boost cannot flicker back on with tiny regenerated reserves', () => {
    const s = createVehicleState('aurora-e'); s.speedMps = 80;
    drive(s, 13, { throttle: 1, brake: 0, steer: 0, nitro: true, performanceMode: true });
    expect(s.nitroCooldownS).toBeGreaterThan(0);
    drive(s, 3.7, { throttle: 1, brake: 0, steer: 0, nitro: true, performanceMode: true });
    expect(s.nitroActive).toBe(false); expect(s.nitro).toBeLessThan(10);
  });
  it('nitro can exceed the factory envelope, while the independent limiter overrides it without a velocity jump', () => {
    const s = createVehicleState('aurora-e'); const def = getVehicleDefinition('aurora-e');
    s.speedMps = def.stockTopSpeedMps; s.temperatureC = 40;
    drive(s, 8, { throttle: 1, brake: 0, steer: 0, nitro: true, performanceMode: true });
    expect(s.speedMps).toBeGreaterThan(def.stockTopSpeedMps + 3);
    expect(s.speedMps).toBeLessThan(def.boostedEnvelopeMps + 1);
    const l = createVehicleState('aurora-e'); l.limiterEnabled = true; l.limiterTargetMps = 30;
    drive(l, 15, { throttle: 1, brake: 0, steer: 0, nitro: true });
    expect(l.speedMps).toBeLessThanOrEqual(30.1);
    l.speedMps = 60; stepVehicle(l, { throttle: 1, brake: 0, steer: 0, nitro: true });
    expect(l.speedMps).toBeGreaterThan(59); // bounded deceleration, never teleport to 30.
  });
  it('power tuning measurably changes high-speed acceleration', () => {
    const low = createVehicleState('atlas-v16'); low.speedMps = 60; low.gear = 5; low.tuning.power = 0.85;
    const high = structuredClone(low); high.tuning.power = 1.12;
    drive(low, 3); drive(high, 3); expect(high.speedMps).toBeGreaterThan(low.speedMps + 1);
  });
});

describe('damage and service state machines (G06/G28)', () => {
  it('small contacts do not destroy a car, large impact damages the struck side and cancels cruise', () => {
    const s = createVehicleState('atlas-v16'); s.cruiseActive = true;
    applyCollision(s, { deltaVMps: 1, side: 'left' }); expect(s.destroyed).toBe(false);
    applyCollision(s, { deltaVMps: 20, side: 'left' });
    expect(s.damage.wheels.frontLeft).toBeGreaterThan(s.damage.wheels.frontRight); expect(s.cruiseActive).toBe(false);
    applyCollision(s, { deltaVMps: 35, side: 'front' }); expect(s.destroyed).toBe(false);
    applyCollision(s, { deltaVMps: 45, side: 'front' }); expect(s.destroyed).toBe(true);
    expect(drive(s, 2).driveForceN).toBe(0);
  });
  it('repairs require a stopped car at an actual station; destruction requires checkpoint recovery', () => {
    const s = createVehicleState('atlas-v16'); applyCollision(s, { deltaVMps: 8, side: 'front' });
    expect(repairVehicle(s, false)).toBe(false); s.speedMps = 10; expect(repairVehicle(s, true)).toBe(false);
    s.speedMps = 0; expect(repairVehicle(s, true)).toBe(true); expect(s.damage.body).toBe(0);
    applyCollision(s, { deltaVMps: 60, side: 'front' }); expect(repairVehicle(s, true)).toBe(false);
  });
  it('stationary EV service requires compatibility and station presence and transfers actual energy', () => {
    const s = createVehicleState('aurora-e'); s.batteryKwh = 10;
    expect(requestService(s, 'stationary', 'fuel')).toBe(false);
    expect(requestService(s, 'stationary', 'electric')).toBe(true);
    const env = { service: { partnerPresent: true, resource: 'electric' as const, relativeSpeedMps: 0, distanceM: 2, atStation: false } };
    drive(s, 4, IDLE_INPUT, env); expect(s.service.phase).toBe('approaching');
    env.service.atStation = true; drive(s, 5, IDLE_INPUT, env);
    expect(s.service.phase).toBe('transferring'); expect(s.batteryKwh).toBeGreaterThan(10); expect(s.service.deliveredKwh).toBeGreaterThan(0);
  });
  it('mobile fuel service cancels on lost link and cannot fill EVs with fuel', () => {
    const s = createVehicleState('atlas-v16'); s.fuelL = 10;
    expect(requestService(s, 'mobile')).toBe(true);
    const env = { service: { partnerPresent: true, resource: 'fuel' as const, relativeSpeedMps: 0, distanceM: 3, atStation: false } };
    drive(s, 5, IDLE_INPUT, env); expect(s.fuelL).toBeGreaterThan(10);
    env.service.partnerPresent = false; stepVehicle(s, IDLE_INPUT, env);
    expect(s.service.phase).toBe('cancelled'); expect(s.service.cooldownS).toBeGreaterThan(0);
    expect(requestService(s)).toBe(false);
  });
  it('service completes at capacity without overshoot; empty vehicle remains eligible for recovery service', () => {
    const s = createVehicleState('aurora-e'), capacity = getVehicleDefinition(s.definitionId).batteryCapacityKwh;
    s.batteryKwh = 0;
    expect(requestService(s, 'stationary')).toBe(true);
    const env = { service: { partnerPresent: true, resource: 'electric' as const, relativeSpeedMps: 0, distanceM: 2, atStation: true } };
    // The station charges at a fixed rate, so the time to fill follows the pack: 2.4 kWh a second.
    drive(s, capacity / 2.4 + 20, IDLE_INPUT, env);
    expect(s.service.phase).toBe('complete'); expect(s.batteryKwh).toBeLessThanOrEqual(capacity); expect(s.batteryKwh).toBeGreaterThan(capacity - 1);
    expect(s.service.deliveredKwh).toBeGreaterThanOrEqual(capacity);
    expect(WHEEL_IDS.every(id => Number.isFinite(s.wheels[id].compressionM))).toBe(true);
  });
});
