import { createVehicleState } from './state';
import { advanceVehicle, VEHICLE_FIXED_DT } from './dynamics';
import { getVehicleDefinition } from './definitions';
import type { AccelerationTiming, VehicleDefinition } from './types';

export type CalibrationComparison = 'NO COMPARABLE TARGET' | 'TEST PROTOCOL UNDISCLOSED' | 'WITHIN PROVISIONAL TOLERANCE' | 'OUTSIDE PROVISIONAL TOLERANCE';
export const ONE_FOOT_METRES = 0.3048;

export interface CalibrationResult {
  vehicleId: string;
  fixture: 'synthetic-level-dry-straight';
  fixedDtS: number;
  acceleration100S: number | null;
  acceleration200S: number | null;
  acceleration300S: number | null;
  oneFootRolloutTimeS: number | null;
  acceleration100WithRolloutS: number | null;
  acceleration200WithRolloutS: number | null;
  acceleration300WithRolloutS: number | null;
  observedPeakKmh: number;
  braking100To0M: number;
  brakingStopReached: boolean;
  fuelUsedL: number;
  energyUsedKwh: number;
  thermalPeakC: number;
  simulatedDurationS: number;
  reference100S: number | null;
  reference200S: number | null;
  reference300S: number | null;
  referenceTiming: AccelerationTiming;
  comparison100: CalibrationComparison;
  comparison200: CalibrationComparison;
  comparison300: CalibrationComparison;
  standingError100Percent: number | null;
  standingError200Percent: number | null;
  rolloutError100Percent: number | null;
  rolloutError200Percent: number | null;
  standingError300Percent: number | null;
  rolloutError300Percent: number | null;
  referenceTopSpeedKmh: number | null;
  topSpeedComparison: CalibrationComparison;
  topSpeedErrorPercent: number | null;
  referenceBraking100To0M: number | null;
  brakingErrorPercent: number | null;
}
/** Closed fictional fixture; no public-road coordinates or complete real-car calibration claim. */
export function calibrateVehicle(def: VehicleDefinition, durationS = 180): CalibrationResult {
  if (!Number.isFinite(durationS) || durationS < 15 || durationS > 600) throw new Error('Calibration duration out of range');
  if (getVehicleDefinition(def.id) !== def) throw new Error('Calibration requires the registered vehicle definition; copied definitions are not simulated.');
  const state = createVehicleState(def);
  let t100: number | null = null; let t200: number | null = null; let t300: number | null = null;
  let rolloutTime: number | null = null; let thermalPeak = state.temperatureC;
  for (let tick = 0; tick < Math.round(durationS / VEHICLE_FIXED_DT); tick++) {
    const oldSpeed = state.speedMps; const oldDistance = state.distanceM;
    advanceVehicle(state, { throttle: 1, brake: 0, steer: 0, performanceMode: true });
    const crossing = (threshold: number) => tick * VEHICLE_FIXED_DT + VEHICLE_FIXED_DT * (threshold - oldSpeed) / Math.max(1e-12, state.speedMps - oldSpeed);
    if (t100 === null && state.speedMps >= 100 / 3.6) t100 = crossing(100 / 3.6);
    if (t200 === null && state.speedMps >= 200 / 3.6) t200 = crossing(200 / 3.6);
    if (t300 === null && state.speedMps >= 300 / 3.6) t300 = crossing(300 / 3.6);
    if (rolloutTime === null && state.distanceM >= ONE_FOOT_METRES) rolloutTime = tick * VEHICLE_FIXED_DT + VEHICLE_FIXED_DT * (ONE_FOOT_METRES - oldDistance) / Math.max(1e-12, state.distanceM - oldDistance);
    thermalPeak = Math.max(thermalPeak, state.temperatureC);
  }
  const brake = createVehicleState(def); brake.speedMps = 100 / 3.6;
  for (let tick = 0; tick < 2400 && brake.speedMps > 1e-6; tick++) advanceVehicle(brake, { throttle: 0, brake: 1, steer: 0 });
  const error = (value: number | null, target: number | null): number | null => target === null || value === null ? null : 100 * (value - target) / target;
  const t100Rollout = t100 !== null && rolloutTime !== null ? t100 - rolloutTime : null;
  const t200Rollout = t200 !== null && rolloutTime !== null ? t200 - rolloutTime : null;
  const t300Rollout = t300 !== null && rolloutTime !== null ? t300 - rolloutTime : null;
  const timing = def.reference.accelerationProtocol?.timing ?? 'undisclosed';
  const compare = (value: number | null, target: number | null, tolerance: number): CalibrationComparison => target === null || value === null ? 'NO COMPARABLE TARGET' : Math.abs(value - target) / target <= tolerance ? 'WITHIN PROVISIONAL TOLERANCE' : 'OUTSIDE PROVISIONAL TOLERANCE';
  const compareAcceleration = (standing: number | null, rollout: number | null, target: number | null): CalibrationComparison => {
    if (target === null) return 'NO COMPARABLE TARGET';
    if (timing === 'undisclosed') return 'TEST PROTOCOL UNDISCLOSED';
    return compare(timing === 'one-foot-rollout' ? rollout : standing, target, 0.1);
  };
  const referenceTopSpeed = def.reference.topSpeedBasis === 'customer-limiter' ? def.reference.customerLimiterKmh
    : def.reference.topSpeedBasis === 'manufacturer-stock-claim' ? def.reference.claimedTopSpeedKmh : null;
  return {
    vehicleId: def.id, fixture: 'synthetic-level-dry-straight', fixedDtS: VEHICLE_FIXED_DT,
    acceleration100S: t100, acceleration200S: t200, acceleration300S: t300, observedPeakKmh: state.peakSpeedMps * 3.6,
    oneFootRolloutTimeS: rolloutTime, acceleration100WithRolloutS: t100Rollout, acceleration200WithRolloutS: t200Rollout, acceleration300WithRolloutS: t300Rollout,
    braking100To0M: brake.distanceM, brakingStopReached: brake.speedMps <= 1e-6, fuelUsedL: state.fuelUsedL, energyUsedKwh: state.energyUsedKwh,
    thermalPeakC: thermalPeak, simulatedDurationS: durationS,
    reference100S: def.reference.acceleration100Seconds, reference200S: def.reference.acceleration200Seconds, reference300S: def.reference.acceleration300Seconds ?? null,
    referenceTiming: timing,
    comparison100: compareAcceleration(t100, t100Rollout, def.reference.acceleration100Seconds),
    comparison200: compareAcceleration(t200, t200Rollout, def.reference.acceleration200Seconds),
    comparison300: compareAcceleration(t300, t300Rollout, def.reference.acceleration300Seconds ?? null),
    standingError100Percent: error(t100, def.reference.acceleration100Seconds), standingError200Percent: error(t200, def.reference.acceleration200Seconds),
    rolloutError100Percent: error(t100Rollout, def.reference.acceleration100Seconds), rolloutError200Percent: error(t200Rollout, def.reference.acceleration200Seconds),
    standingError300Percent: error(t300, def.reference.acceleration300Seconds ?? null), rolloutError300Percent: error(t300Rollout, def.reference.acceleration300Seconds ?? null),
    referenceTopSpeedKmh: referenceTopSpeed, topSpeedComparison: compare(state.peakSpeedMps * 3.6, referenceTopSpeed, 0.05),
    topSpeedErrorPercent: error(state.peakSpeedMps * 3.6, referenceTopSpeed),
    referenceBraking100To0M: def.reference.braking100To0M ?? null, brakingErrorPercent: error(brake.distanceM, def.reference.braking100To0M ?? null),
  };
}
