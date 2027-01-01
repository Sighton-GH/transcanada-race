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
/** Road grip at and below which a tyre works fully as a wet tyre. */
const WET_ROAD_GRIP = 0.8;
/**
 * A compound's share of the car's grip on this road. It moves from its dry to its wet value as the road loses grip:
 * a step at one value made the all-weather tyre worse than stock in light rain and then 23% better within one tick.
 */
export function compoundGrip(compound: VehicleTuning['tyreCompound'], roadGrip: number): number {
  const wet = Math.max(0, Math.min(1, (1 - roadGrip) / (1 - WET_ROAD_GRIP)));
  return compound === 'sport' ? 1 - 0.06 * wet : compound === 'all-weather' ? 0.91 + 0.21 * wet : 0.94;
}
export function isStockTuning(tuning: VehicleTuning): boolean {
  return (Object.keys(STOCK_TUNING) as (keyof VehicleTuning)[]).every(key => tuning[key] === STOCK_TUNING[key]);
}
export const TUNING_PRESETS: Readonly<Record<string, VehicleTuning>> = {
  stock: { ...STOCK_TUNING },
  endurance: { ...STOCK_TUNING, power: 0.9, aero: 0.9, suspension: 0.85, tyreCompound: 'road' },
  handling: { ...STOCK_TUNING, aero: 1.25, suspension: 1.2, brakeBias: 0.64 },
  wet: { ...STOCK_TUNING, power: 0.9, suspension: 0.8, tyreCompound: 'all-weather' },
  // The stage is long straights and gentle bends (the road never asks for less than about 100 km/h and half of it
  // allows more than 290 km/h), so a setup that keeps the drag down beats one that adds downforce: measured on the
  // Atlas, stock reaches 421 km/h, power 1.12 reaches 429 and aero 0.8 reaches 425, while the shortest final drive
  // (1.15) reaches only 402. This is the one-click version of that, and the garage shows the figures.
  speed: { ...STOCK_TUNING, power: 1.12, aero: 0.8, finalDrive: 0.85 },
};
