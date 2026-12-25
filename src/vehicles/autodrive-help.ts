import type { VehicleDefinition } from './types';

/**
 * What the car gets while the autopilot drives and never while a player does (the owner's choice, 23 December 2026):
 * grippier tyres, far more downforce and stiffer springs. It comes with each physics step (VehicleEnvironment.autodriveHelp),
 * not with the car's own state, so it is never saved, never tuned and never given to a rival.
 */
export const AUTODRIVE_HELP = {
  /** Tyre grip and cornering stiffness, times the car's own. */
  grip: 1.5, stiffness: 4,
  /**
   * Downforce area added, m2, and springs and dampers times the car's own, to carry it. With springs only 4 times as stiff
   * the downforce pressed the car's floor towards the road, and the driver held about 380 km/h on every straight, with power
   * to spare, to keep the floor clear of the bumps. At 8 the floor stays 13 cm up at 430 km/h and the engine sets the speed.
   */
  downforceAreaM2: 12, springs: 8, dampers: 3.5,
  /** Most a wheel carries then, times the car's weight: the downforce alone is several times that weight at speed. */
  wheelLoadLimit: 4,
  /** Seconds over which it comes in, and fades after the player takes the wheel, so that the car never changes in a step:
   * taken away at once at 370 km/h it wrecked cars that a skilled driver was already slowing down. */
  riseS: 1, fadeS: 6,
};
const STEPS = 40;
const made = new WeakMap<VehicleDefinition, Map<number, VehicleDefinition>>();

/** The car's figures with this share (0 to 1) of the help. */
export function helpedDefinition(def: VehicleDefinition, share: number | undefined): VehicleDefinition {
  const step = Number.isFinite(share) ? Math.round(Math.max(0, Math.min(1, share!)) * STEPS) : 0;
  if (!step) return def;
  let steps = made.get(def); if (!steps) made.set(def, steps = new Map());
  let helped = steps.get(step);
  if (!helped) {
    const t = step / STEPS, H = AUTODRIVE_HELP, times = (value: number, by: number) => value * (1 + (by - 1) * t);
    helped = Object.freeze({ ...def, tyreGrip: times(def.tyreGrip, H.grip), corneringStiffnessNPerRad: times(def.corneringStiffnessNPerRad, H.stiffness), downforceAreaM2: def.downforceAreaM2 + H.downforceAreaM2 * t,
      springRateNPerM: times(def.springRateNPerM, H.springs), dampingNsPerM: times(def.dampingNsPerM, H.dampers),
      wheelLoadLimit: (def.wheelLoadLimit ?? 1.5) + (H.wheelLoadLimit - (def.wheelLoadLimit ?? 1.5)) * t });
    steps.set(step, helped);
  }
  return helped;
}
/** The share a moment later: rising while the autopilot drives, fading once it does not. */
export function nextAutodriveHelp(share: number, driving: boolean, dt: number): number {
  return driving ? Math.min(1, share + dt / AUTODRIVE_HELP.riseS) : Math.max(0, share - dt / AUTODRIVE_HELP.fadeS);
}
