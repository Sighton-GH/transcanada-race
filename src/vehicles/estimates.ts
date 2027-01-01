/**
 * What a setup does on a straight road, worked out with the same physics the game drives (dynamics.ts), so
 * the garage can show the trade a tuning change makes instead of leaving the player to guess. Full throttle
 * from rest on a dry, level road: top speed and the time to 200 km/h.
 *
 * These are estimates of the simulation, not of any real car, and they are cached per car and setup because
 * the garage asks again on every change and one run is a few thousand fixed steps.
 */
import { getVehicleDefinition } from './definitions';
import { stepVehicle } from './dynamics';
import { createVehicleState } from './state';
import type { VehicleTuning } from './types';

export interface SetupEstimate {
  /** Fastest speed the car reaches, km/h. */
  topSpeedKmh: number;
  /** Seconds to 200 km/h, or null if the car cannot reach it. */
  zeroTo200S: number | null;
}

const DT = 1 / 120;
/** Longest run, seconds. Every car here reaches its terminal speed well inside it. */
const MOST_S = 120;
/** The run may end once the car has gained less than this over this many seconds. */
const SETTLED_MPS = .1, SETTLED_S = 3, EARLIEST_SETTLE_S = 40;
const cache = new Map<string, SetupEstimate>();

function setupKey(definitionId: string, tuning: VehicleTuning): string {
  return [definitionId, tuning.power, tuning.finalDrive, tuning.aero, tuning.suspension, tuning.brakeBias, tuning.tyreCompound].join('|');
}

export function estimateSetup(definitionId: string, tuning: VehicleTuning): SetupEstimate {
  const key = setupKey(definitionId, tuning), known = cache.get(key);
  if (known) return known;
  const vehicle = createVehicleState(getVehicleDefinition(definitionId));
  vehicle.tuning = { ...tuning };
  let peak = 0, zeroTo200S: number | null = null, markS = 0, markMps = 0;
  const steps = Math.round(MOST_S / DT);
  for (let step = 0; step < steps; step++) {
    stepVehicle(vehicle, { throttle: 1, brake: 0, steer: 0, performanceMode: true }, { grip: 1 }, DT);
    const elapsedS = (step + 1) * DT, speed = Math.abs(vehicle.speedMps);
    if (zeroTo200S === null && speed * 3.6 >= 200) zeroTo200S = elapsedS;
    if (speed > peak) peak = speed;
    if (elapsedS >= markS + SETTLED_S) {
      if (elapsedS >= EARLIEST_SETTLE_S && speed - markMps < SETTLED_MPS) break;
      markS = elapsedS; markMps = speed;
    }
  }
  const estimate: SetupEstimate = {
    topSpeedKmh: Math.round(peak * 3.6),
    zeroTo200S: zeroTo200S === null ? null : Math.round(zeroTo200S * 10) / 10,
  };
  cache.set(key, estimate);
  return estimate;
}

/** The same, for a car as it stands in the garage. */
export function estimateVehicle(vehicle: { definitionId: string; tuning: VehicleTuning }): SetupEstimate {
  return estimateSetup(vehicle.definitionId, vehicle.tuning);
}
