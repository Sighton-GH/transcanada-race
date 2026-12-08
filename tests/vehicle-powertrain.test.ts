import { describe, expect, it } from 'vitest';
import { createVehicleState, getVehicleDefinition, NPC_VEHICLES, stepVehicle, VEHICLES, VEHICLE_FIXED_DT } from '../src/vehicles';
import { redlineTorqueFactor, torqueRatioAtRpm } from '../src/vehicles/powertrain';

const fullPower = { throttle: 1, brake: 0, steer: 0, performanceMode: true };

describe('physical shaft speed and estimated torque-map calibration', () => {
  it('cuts drive torque above maximum shaft speed for every propulsion type, including nitro, without clamping motion', () => {
    for (const def of [...VEHICLES, ...NPC_VEHICLES]) {
      const state = createVehicleState(def);
      state.assists.automaticGearbox = false; state.gear = 1; state.turboSpool = 1;
      const actualRpm = def.redlineRpm + 350;
      state.speedMps = actualRpm * Math.PI / 30 * def.wheelRadiusM / (def.gearRatios[0]! * def.finalDrive);
      const speed = state.speedMps; const position = { ...state.position };
      const telemetry = stepVehicle(state, { ...fullPower, nitro: true }, { integrateMotion: false });
      expect(telemetry.driveForceN, def.id).toBe(0);
      expect(state.engineRpm, def.id).toBeCloseTo(actualRpm, 7);
      expect(state.speedMps, def.id).toBe(speed); expect(state.position).toEqual(position);
      expect(telemetry.longitudinalForceN, def.id).toBeLessThan(0);
    }
  });
  it('retains a bounded soft torque cut and actual overrun speed instead of reporting a fictitious clamped tachometer', () => {
    const def = getVehicleDefinition('aurora-e');
    expect(redlineTorqueFactor(def, def.redlineRpm)).toBe(1);
    expect(redlineTorqueFactor(def, def.redlineRpm + 150)).toBe(0.5);
    expect(redlineTorqueFactor(def, def.redlineRpm + 300)).toBe(0);
    const state = createVehicleState(def);
    const aboveCutSpeed = (def.redlineRpm + 500) * Math.PI / 30 * def.wheelRadiusM / def.finalDrive;
    state.speedMps = aboveCutSpeed;
    const result = stepVehicle(state, fullPower);
    expect(result.driveForceN).toBe(0); expect(state.speedMps).toBeLessThan(aboveCutSpeed);
    expect(state.speedMps).toBeGreaterThan(aboveCutSpeed - 0.2); expect(state.engineRpm).toBeGreaterThan(def.redlineRpm);
  });
  it('uses a well-formed effective torque curve while preserving both published torque and power ceilings', () => {
    const def = getVehicleDefinition('aurora-e');
    expect(def.peakPowerW).toBe(1408000); expect(def.peakTorqueNm).toBe(2340);
    expect(def.peakTorqueNm * def.finalDrive * 0.95).toBeCloseTo(13430, 8);
    const points = def.torqueCurve!;
    expect(points[0]!.normalizedRpm).toBe(0); expect(points.at(-1)!.normalizedRpm).toBe(1);
    for (let i = 0; i < points.length; i++) {
      expect(points[i]!.torqueRatio).toBeGreaterThan(0); expect(points[i]!.torqueRatio).toBeLessThanOrEqual(1);
      if (i) expect(points[i]!.normalizedRpm).toBeGreaterThan(points[i - 1]!.normalizedRpm);
    }
    let peakWheelPower = 0;
    for (let speed = 1; speed <= 110; speed += 1) {
      const state = createVehicleState(def); state.speedMps = speed;
      const result = stepVehicle(state, fullPower, { integrateMotion: false });
      expect(result.driveForceN * speed).toBeLessThanOrEqual(def.peakPowerW * 0.95 + 1e-6);
      expect(result.driveForceN * def.wheelRadiusM).toBeLessThanOrEqual(13430 + 1e-6);
      peakWheelPower = Math.max(peakWheelPower, result.driveForceN * speed);
    }
    expect(peakWheelPower).toBeGreaterThan(def.peakPowerW * 0.95 * 0.98);
    expect(torqueRatioAtRpm(def, def.redlineRpm * 0.25)).toBeCloseTo(0.86, 12);
  });
  it('lets both electric cars physically exceed their stock customer envelopes with boost while respecting mechanical RPM and resource bounds', () => {
    for (const def of VEHICLES.filter(d => d.propulsion === 'electric')) {
      const state = createVehicleState(def); state.speedMps = def.stockTopSpeedMps;
      const startingEnergy = state.batteryKwh;
      for (let tick = 0; tick < 10 / VEHICLE_FIXED_DT; tick++) stepVehicle(state, { ...fullPower, nitro: true });
      expect(state.speedMps, def.id).toBeGreaterThan(def.stockTopSpeedMps + 2);
      expect(state.speedMps, def.id).toBeLessThan(def.boostedEnvelopeMps);
      expect(state.engineRpm, def.id).toBeLessThan(def.redlineRpm + 300);
      expect(state.batteryKwh).toBeLessThan(startingEnergy);
      expect(state.nitro).toBeGreaterThan(0); expect(state.nitro).toBeLessThan(25);
    }
  });
});
