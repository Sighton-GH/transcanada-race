/**
 * Wear from driving (G06/G07): the engine, tyres, brakes and suspension wear with every kilometre, and faster with hard
 * use: a working or over-revved engine, nitro, sliding tyres, hard braking and rough ground. It is kept apart from crash
 * damage (damage.ts): wear never takes durability and never totals a car. A little wear changes nothing; past FADE_FROM a
 * part fades step by step, and even a part worn right through leaves a car that drives, steers and stops.
 *
 * Tyre wear is WheelState.wear, as it always was; the rest is VehicleState.wear, absent in older saves (as new).
 * Game balance (modelled), not measured service lives: docs/DAMAGE.md has the figures and what a full drive uses.
 */
import { WHEEL_IDS, type VehicleState, type VehicleWear } from './types';

export type WearPart = 'engine' | 'tyres' | 'brakes' | 'suspension';
export const WEAR_PARTS: readonly WearPart[] = ['engine', 'tyres', 'brakes', 'suspension'];

export const WEAR = {
  /** Metres at the gentlest use that would wear a part right through. */
  engineLifeM: 1_100_000, tyreLifeM: 900_000, suspensionLifeM: 1_300_000,
  /** Engine: added per unit of load squared, from 80% of the redline up to it, and while nitro burns. */
  engineLoad: 2.5, engineRevs: 1.5, engineNitro: 4,
  /** Tyres: added per unit of (speed / 100 m/s) squared, per unit of the grip in use squared, and off the road. */
  tyreSpeed: 2.5, tyreUse: 4, tyreRough: 6,
  /** Brakes: work per kilogram of car that wears them out. */
  brakeLifeJPerKg: 1_200_000,
  /** Suspension: added per metre the springs travel in each metre driven, and off the road. */
  suspensionTravel: 60, suspensionRough: 8,
} as const;

/** Below this share of wear a part is as good as new; above it, it fades towards the values in wearFactors. */
export const WEAR_FADE_FROM = 0.3;
/** The HUD and the driver's messages call a part worn from here, and badly worn from the second. */
export const WEAR_WARN = [0.5, 0.8] as const;
/** What each part counts for in the price of a service (sums to 1). */
export const WEAR_SHARE: Readonly<Record<WearPart, number>> = { engine: 0.35, tyres: 0.35, brakes: 0.15, suspension: 0.15 };

const unit = (x: number | undefined) => x !== undefined && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0;

export function createWear(): VehicleWear { return { engine: 0, brakes: 0, suspension: 0 }; }

/** Wear of one part, 0 as new to 1 worn right through. */
export function partWear(state: Readonly<Pick<VehicleState, 'wear' | 'wheels'>>, part: WearPart): number {
  if (part === 'tyres') return WHEEL_IDS.reduce((sum, id) => sum + unit(state.wheels[id].wear), 0) / 4;
  return unit(state.wear?.[part]);
}
/** Everything together, weighted by what it costs to put right. */
export function overallWear(state: Readonly<Pick<VehicleState, 'wear' | 'wheels'>>): number {
  return WEAR_PARTS.reduce((sum, part) => sum + WEAR_SHARE[part] * partWear(state, part), 0);
}
export function worstWear(state: Readonly<Pick<VehicleState, 'wear' | 'wheels'>>): { part: WearPart; wear: number } {
  let worst: { part: WearPart; wear: number } = { part: 'engine', wear: partWear(state, 'engine') };
  for (const part of WEAR_PARTS) { const wear = partWear(state, part); if (wear > worst.wear) worst = { part, wear }; }
  return worst;
}

/** How far a part has faded, 0 to 1: nothing until WEAR_FADE_FROM. */
export function wearFade(wear: number | undefined): number { return Math.max(0, (unit(wear) - WEAR_FADE_FROM) / (1 - WEAR_FADE_FROM)); }
/** How much more an engine worn right through burns (dynamics.ts). */
export const WORN_ENGINE_FUEL = 0.12;
export interface WearFactors { power: number; topSpeed: number; brakes: number; cornering: number; steerRate: number; vibrationRad: number }
const AS_NEW: Readonly<WearFactors> = { power: 1, topSpeed: 1, brakes: 1, cornering: 1, steerRate: 1, vibrationRad: 0 };
/** What worn parts (not the tyres, whose grip is in dynamics.ts) take off the car, combined with damage in limp.ts. */
export function wearFactors(wear: Readonly<VehicleWear> | undefined): Readonly<WearFactors> {
  // Most cars, every physics step: nothing has faded yet.
  if (!wear || wear.engine <= WEAR_FADE_FROM && wear.brakes <= WEAR_FADE_FROM && wear.suspension <= WEAR_FADE_FROM) return AS_NEW;
  const engine = wearFade(wear?.engine), brakes = wearFade(wear?.brakes), suspension = wearFade(wear?.suspension);
  return { power: 1 - 0.3 * engine, topSpeed: 1 - 0.1 * engine, brakes: 1 - 0.35 * brakes, cornering: 1 - 0.2 * suspension,
    steerRate: 1 - 0.15 * suspension, vibrationRad: 0.0015 * suspension };
}

/** What the car did in one physics step, for the wear it costs. */
export interface WearUse {
  distanceM: number; speedMps: number;
  /** Shaft power as a share of the car's peak, and engine speed as a share of the redline. */
  load: number; revs: number; nitro: boolean;
  /** Share of the grip each axle used, front and rear. */
  frontUse: number; rearUse: number;
  /** Work the friction brakes did, in joules per kilogram of car. */
  brakeJPerKg: number;
  /** Metres the springs moved, averaged over the wheels. */
  springTravelM: number;
  /** Off the road. */
  rough: boolean;
}
const add = (value: number, amount: number) => Number.isFinite(amount) && amount > 0 ? Math.min(1, value + amount) : value;
export function stepWear(state: VehicleState, use: WearUse): void {
  if (!(use.distanceM > 0) || state.destroyed) return;
  const wear = state.wear ??= createWear();
  const revs = Math.max(0, Math.min(1.2, (use.revs - 0.8) / 0.2));
  wear.engine = add(wear.engine, use.distanceM / WEAR.engineLifeM * (1 + WEAR.engineLoad * use.load ** 2 + WEAR.engineRevs * revs + (use.nitro ? WEAR.engineNitro : 0)));
  wear.brakes = add(wear.brakes, use.brakeJPerKg / WEAR.brakeLifeJPerKg);
  wear.suspension = add(wear.suspension, (use.distanceM * (1 + (use.rough ? WEAR.suspensionRough : 0)) + use.springTravelM * WEAR.suspensionTravel) / WEAR.suspensionLifeM);
  const rolling = 1 + WEAR.tyreSpeed * (use.speedMps / 100) ** 2 + (use.rough ? WEAR.tyreRough : 0);
  const front = use.distanceM / WEAR.tyreLifeM * (rolling + WEAR.tyreUse * Math.min(1, use.frontUse) ** 2), rear = use.distanceM / WEAR.tyreLifeM * (rolling + WEAR.tyreUse * Math.min(1, use.rearUse) ** 2);
  const { frontLeft, frontRight, rearLeft, rearRight } = state.wheels;
  if (frontLeft.grounded) frontLeft.wear = add(frontLeft.wear, front);
  if (frontRight.grounded) frontRight.wear = add(frontRight.wear, front);
  if (rearLeft.grounded) rearLeft.wear = add(rearLeft.wear, rear);
  if (rearRight.grounded) rearRight.wear = add(rearRight.wear, rear);
}
/** Takes a share (0 to 1) off every part's wear together; 1 makes the car as new. */
export function restoreWear(state: VehicleState, share = 1): void {
  const left = 1 - unit(share), wear = state.wear ??= createWear();
  wear.engine *= left; wear.brakes *= left; wear.suspension *= left;
  for (const id of WHEEL_IDS) state.wheels[id].wear = unit(state.wheels[id].wear) * left;
}
