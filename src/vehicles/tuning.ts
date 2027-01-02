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
/**
 * The one-click setups, named for what each one changes rather than for what a driver might hope it does. The label
 * and the line under the Preset row are the honest part: a name that sold grip the setup does not add (or a wet gain
 * the tyre does not give) would be the game lying to the player in its own garage.
 */
export const TUNING_PRESETS: Readonly<Record<string, VehicleTuning>> = {
  stock: { ...STOCK_TUNING },
  touring: { ...STOCK_TUNING, power: 0.9, aero: 0.9, suspension: 0.85, tyreCompound: 'road' },
  downforce: { ...STOCK_TUNING, aero: 1.25, suspension: 1.2, brakeBias: 0.64 },
  wet: { ...STOCK_TUNING, power: 0.9, suspension: 0.8, tyreCompound: 'all-weather' },
  // The stage is long straights and gentle bends (the road never asks for less than about 100 km/h and half of it
  // allows more than 290 km/h), so a setup that keeps the drag down beats one that adds downforce: measured on the
  // Atlas, stock reaches 421 km/h, power 1.12 reaches 429 and aero 0.8 reaches 425, while the shortest final drive
  // (1.15) reaches only 402. This is the one-click version of that, and the garage shows the figures.
  topSpeed: { ...STOCK_TUNING, power: 1.12, aero: 0.8, finalDrive: 0.85 },
};
/** What each preset is called on screen, and the line under the Preset row that says what it really changes. */
export const PRESET_NAMES: Readonly<Record<string, readonly [string, string]>> = {
  stock: ['Stock', 'The car as it comes.'],
  touring: ['Touring', 'Softer springs, less power, a harder tyre. Less grip in the dry, and no more in the wet.'],
  downforce: ['Downforce', 'More downforce and stiffer springs. Grip that arrives with speed, and more drag.'],
  wet: ['Wet', 'All-weather tyres. More grip in rain, less in the dry.'],
  topSpeed: ['Top speed', 'More power, less drag, taller gears. How much you gain depends on the car.'],
};
/** The preset a setup is exactly, so the garage can say which one the car is on; null once a slider has moved. */
export function presetOf(tuning: VehicleTuning): string | null {
  for (const [key, preset] of Object.entries(TUNING_PRESETS)) {
    if ((Object.keys(preset) as (keyof VehicleTuning)[]).every(field => preset[field] === tuning[field])) return key;
  }
  return null;
}
