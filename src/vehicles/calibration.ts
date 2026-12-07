import { createVehicleState } from './state';
import { stepVehicle, VEHICLE_FIXED_DT } from './dynamics';
import type { VehicleDefinition } from './types';

export interface CalibrationResult {
  vehicleId: string;
  fixture: 'synthetic-level-dry-straight';
  fixedDtS: number;
  acceleration100S: number | null;
  acceleration200S: number | null;
  observedPeakKmh: number;
  braking100To0M: number;
  fuelUsedL: number;
  energyUsedKwh: number;
  thermalPeakC: number;
  simulatedDurationS: number;
  reference100S: number | null;
  reference200S: number | null;
  comparison100: 'NO COMPARABLE TARGET' | 'WITHIN PROVISIONAL TOLERANCE' | 'OUTSIDE PROVISIONAL TOLERANCE';
  comparison200: 'NO COMPARABLE TARGET' | 'WITHIN PROVISIONAL TOLERANCE' | 'OUTSIDE PROVISIONAL TOLERANCE';
}
/** Closed fictional test fixture. It does not use public-road coordinates or imply verified real-car calibration. */
export function calibrateVehicle(def: VehicleDefinition, durationS = 180): CalibrationResult {
  if (!Number.isFinite(durationS) || durationS < 15 || durationS > 600) throw new Error('Calibration duration out of range');
  const state = createVehicleState(def);
  let t100: number | null = null; let t200: number | null = null; let thermalPeak = state.temperatureC;
  for (let tick = 0; tick < Math.round(durationS / VEHICLE_FIXED_DT); tick++) {
    const oldSpeed = state.speedMps;
    stepVehicle(state, { throttle: 1, brake: 0, steer: 0, performanceMode: true });
    const crossing = (threshold: number) => tick * VEHICLE_FIXED_DT + VEHICLE_FIXED_DT * (threshold - oldSpeed) / Math.max(1e-12, state.speedMps - oldSpeed);
    if (t100 === null && state.speedMps >= 100 / 3.6) t100 = crossing(100 / 3.6);
    if (t200 === null && state.speedMps >= 200 / 3.6) t200 = crossing(200 / 3.6);
    thermalPeak = Math.max(thermalPeak, state.temperatureC);
  }
  const brake = createVehicleState(def); brake.speedMps = 100 / 3.6;
  for (let tick = 0; tick < 2400 && brake.speedMps > 0.2; tick++) stepVehicle(brake, { throttle: 0, brake: 1, steer: 0 });
  const compare = (value: number | null, target: number | null): CalibrationResult['comparison100'] => target === null || value === null ? 'NO COMPARABLE TARGET' : Math.abs(value - target) / target <= 0.1 ? 'WITHIN PROVISIONAL TOLERANCE' : 'OUTSIDE PROVISIONAL TOLERANCE';
  return {
    vehicleId: def.id, fixture: 'synthetic-level-dry-straight', fixedDtS: VEHICLE_FIXED_DT,
    acceleration100S: t100, acceleration200S: t200, observedPeakKmh: state.peakSpeedMps * 3.6,
    braking100To0M: brake.distanceM, fuelUsedL: state.fuelUsedL, energyUsedKwh: state.energyUsedKwh,
    thermalPeakC: thermalPeak, simulatedDurationS: durationS,
    reference100S: def.reference.acceleration100Seconds, reference200S: def.reference.acceleration200Seconds,
    comparison100: compare(t100, def.reference.acceleration100Seconds),
    comparison200: compare(t200, def.reference.acceleration200Seconds),
  };
}
