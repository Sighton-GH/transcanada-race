import type { VehicleDefinition } from './types';

/** Bounded linear interpolation of the effective shaft-torque map, before the power ceiling. */
export function torqueRatioAtRpm(def: VehicleDefinition, rpm: number): number {
  const normalized = Math.max(0, rpm / Math.max(1, def.redlineRpm));
  const points = def.torqueCurve;
  if (!points?.length) return def.propulsion === 'electric' ? 1 : Math.max(0.45, Math.min(1, 0.68 + 0.35 * Math.sin(normalized * Math.PI)));
  if (normalized <= points[0]!.normalizedRpm) return points[0]!.torqueRatio;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!; const b = points[i]!;
    if (normalized > b.normalizedRpm) continue;
    const fraction = (normalized - a.normalizedRpm) / (b.normalizedRpm - a.normalizedRpm);
    return a.torqueRatio + (b.torqueRatio - a.torqueRatio) * fraction;
  }
  return points[points.length - 1]!.torqueRatio;
}

/** A torque cut, never an edit to body/wheel velocity. Coasting can still overrun the motor. */
export function redlineTorqueFactor(def: VehicleDefinition, rpm: number): number {
  return Math.max(0, Math.min(1, 1 - Math.max(0, rpm - def.redlineRpm) / 300));
}
