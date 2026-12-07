import type { VehicleTuning } from './types';

export const STOCK_TUNING: Readonly<VehicleTuning> = Object.freeze({
  power: 1, finalDrive: 1, aero: 1, suspension: 1, brakeBias: 0.62, tyreCompound: 'sport',
});
export const TUNING_LIMITS = {
  power: [0.85, 1.12], finalDrive: [0.85, 1.15], aero: [0.8, 1.3],
  suspension: [0.7, 1.35], brakeBias: [0.5, 0.72],
} as const;
export function sanitizeTuning(input: Partial<VehicleTuning>): VehicleTuning {
  const result = { ...STOCK_TUNING };
  for (const key of Object.keys(TUNING_LIMITS) as (keyof typeof TUNING_LIMITS)[]) {
    const value = input[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      result[key] = Math.max(TUNING_LIMITS[key][0], Math.min(TUNING_LIMITS[key][1], value));
    }
  }
  if (input.tyreCompound && ['road', 'sport', 'all-weather'].includes(input.tyreCompound)) {
    result.tyreCompound = input.tyreCompound;
  }
  return result;
}
export function isStockTuning(tuning: VehicleTuning): boolean {
  return (Object.keys(STOCK_TUNING) as (keyof VehicleTuning)[]).every(key => tuning[key] === STOCK_TUNING[key]);
}
export const TUNING_PRESETS: Readonly<Record<string, VehicleTuning>> = {
  stock: { ...STOCK_TUNING },
  endurance: { ...STOCK_TUNING, power: 0.9, aero: 0.9, suspension: 0.85, tyreCompound: 'road' },
  handling: { ...STOCK_TUNING, aero: 1.25, suspension: 1.2, brakeBias: 0.64 },
  wet: { ...STOCK_TUNING, power: 0.9, suspension: 0.8, tyreCompound: 'all-weather' },
};
