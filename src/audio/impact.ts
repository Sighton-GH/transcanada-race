/**
 * Collision sound shaping (G32.06, D44 impact acoustics). Original procedural sound: a filtered
 * noise burst whose loudness, brightness and length follow the physical velocity change of the
 * contact reported by the physics world. Heard from the cockpit it is duller, as cabin panels
 * pass little of the high end.
 */
export type ImpactSide = 'front' | 'rear' | 'left' | 'right' | 'bottom';
export interface ImpactSound { gain: number; lowpassHz: number; attackS: number; decayS: number }

/** Contacts below this velocity change are not reported as impacts by the physics world. */
export const IMPACT_MIN_DELTA_V_MPS = 1.5;
const FULL_DELTA_V_MPS = 18;

export function impactSound(deltaVMps: number, side: ImpactSide, options: { cockpit: boolean; reducedAudio: boolean }): ImpactSound | null {
  if (!Number.isFinite(deltaVMps) || deltaVMps < IMPACT_MIN_DELTA_V_MPS) return null;
  const severity = Math.min(1, (deltaVMps - IMPACT_MIN_DELTA_V_MPS) / (FULL_DELTA_V_MPS - IMPACT_MIN_DELTA_V_MPS));
  // Scrapes along a side are lighter and brighter than a head-on hit; a grounding thump is low.
  const sideScale = side === 'bottom' ? .7 : side === 'left' || side === 'right' ? .85 : 1;
  const bright = side === 'bottom' ? 260 : side === 'left' || side === 'right' ? 1500 : 900;
  let gain = (.12 + .38 * Math.sqrt(severity)) * sideScale;
  let lowpassHz = bright + 2600 * severity;
  if (options.cockpit) { gain *= .8; lowpassHz *= .45; }
  if (options.reducedAudio) gain *= .45;
  return { gain: Math.min(.5, gain), lowpassHz: Math.max(120, Math.min(5000, lowpassHz)), attackS: .004, decayS: .12 + .45 * severity };
}

/** Steel rubbing along a wall, by the speed along it and how hard the car is pushed on it. */
export function scrapeSound(slideMps: number, pushMps2: number, options: { cockpit: boolean; reducedAudio: boolean }): Pick<ImpactSound, 'gain' | 'lowpassHz'> | null {
  if (!(slideMps > 3) || !(pushMps2 > 0)) return null;
  const level = Math.min(1, slideMps / 45) * Math.min(1, Math.sqrt(pushMps2 / 30));
  return { gain: .16 * level * (options.cockpit ? .8 : 1) * (options.reducedAudio ? .45 : 1), lowpassHz: (900 + 1900 * Math.min(1, slideMps / 45)) * (options.cockpit ? .5 : 1) };
}

export function impactCaption(side: ImpactSide): string {
  return side === 'bottom' ? 'Underbody impact' : side === 'front' ? 'Impact at the front' : side === 'rear' ? 'Impact at the rear' : `Impact on the ${side}`;
}
