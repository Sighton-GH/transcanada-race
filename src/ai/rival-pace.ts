// Rival race pace, shared by far-field rivals (stepRivals) and near physical rivals
// (physical-agents.ts), so a rival drives the same whether or not the player can see it.
// 06-RACER-AI and D39: same car abilities as the player, no catch-up, ranked by real progress.
// Engineering estimates, not measured racing data.
import type { TrafficAgent } from './traffic';
import type { RivalTraits } from '../race/types';
import type { VehicleDefinition } from '../vehicles';

const GRAVITY = 9.80665;
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
const angle = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));

/**
 * Open-road cruising speed a rival aims for on a straight, dry, empty highway: about twice the
 * posted limit for the fastest drivers (roughly 210 to 235 km/h where the limit is 100 km/h),
 * never above 85% of the car's stock top speed. Wet roads and engine damage slow it as before.
 */
export function rivalCruiseSpeedMps(def: Pick<VehicleDefinition, 'stockTopSpeedMps'>, traits: Pick<RivalTraits, 'pace'>, roadSpeedMps: number, grip: number, powertrainDamage: number): number {
  const pace = clamp(traits.pace, 0, 1);
  const open = Math.min(def.stockTopSpeedMps * 0.85, roadSpeedMps * (0.9 + pace * 1.5));
  return open * Math.sqrt(clamp(grip, .15, 1)) * (1 - clamp(powertrainDamage, 0, 1) * .5);
}

/** Lateral acceleration a rival uses in bends (m/s²): the same budget as the near route follower. */
export function rivalCornerBudgetMps2(def: Pick<VehicleDefinition, 'tyreGrip'>, grip: number): number {
  return GRAVITY * clamp(grip, .15, 1.2) * Math.min(def.tyreGrip * .43, .55);
}

/** Braking a rival plans with ahead of a bend (m/s²): the same as the near route follower. */
export function rivalPlanningBrakeMps2(grip: number): number {
  return Math.max(1.1, GRAVITY * clamp(grip, .15, 1.2) * .36);
}

/**
 * Highest speed at progressM that still lets the rival slow for every bend within its stopping
 * distance, using the same corner rule as the near route follower in physical-agents.ts.
 */
export function rivalCornerLimitMps(curvatureAt: (progressM: number) => number, progressM: number, endM: number, speedMps: number,
    def: Pick<VehicleDefinition, 'tyreGrip'>, grip: number): number {
  const lateral = rivalCornerBudgetMps2(def, grip), brake = rivalPlanningBrakeMps2(grip);
  const preview = clamp(speedMps * speedMps / (2 * brake) + 35, 45, 600);
  let limit = Infinity;
  for (let distance = 0; distance <= preview; distance += 10) {
    const s = progressM + distance;
    if (s > endM) break;
    const curvature = curvatureAt(s);
    if (curvature > 1e-5) {
      const corner = Math.sqrt(lateral / curvature);
      limit = Math.min(limit, Math.sqrt(corner * corner + 2 * brake * Math.max(0, distance - 9)));
    }
  }
  return limit;
}

/**
 * Civilian traffic slows a rival that has to thread through it: each same-direction car within
 * 200 m ahead costs about 10% of pace, to at most 40%. A rival still passes, so it is never held
 * to the traffic's own speed. The near-field rivals do real gap and lane checks instead.
 */
export function rivalTrafficFactor(traffic: readonly Pick<TrafficAgent, 'progressM' | 'direction'>[] | undefined, progressM: number): number {
  if (!traffic?.length) return 1;
  let ahead = 0;
  for (const agent of traffic) if (agent.direction === 1 && agent.progressM > progressM && agent.progressM - progressM <= 200) ahead++;
  return Math.max(.6, 1 / (1 + .1 * ahead));
}

/**
 * Centreline curvature (1/m) by chainage, from headings 5 m either side of each point, the same
 * estimate the near route follower uses. Worked out every spacingM metres, a few kilometres at a time
 * when a rival first comes near them; looked up nearest.
 */
export function routeCurvatureSampler(sample: (chainage: number) => { heading: number }, lengthM: number, spacingM = 10): (progressM: number) => number {
  const count = Math.max(1, Math.ceil(lengthM / spacingM) + 1);
  const table = new Float32Array(count), BLOCK = 256, known = new Uint8Array(Math.ceil(count / BLOCK));
  const fill = (block: number) => {
    known[block] = 1;
    for (let i = block * BLOCK, end = Math.min(count, i + BLOCK); i < end; i++) {
      const s = Math.min(lengthM, i * spacingM);
      const a = sample(Math.max(0, s - 5)), b = sample(Math.min(lengthM, s + 5));
      const span = Math.min(lengthM, s + 5) - Math.max(0, s - 5);
      table[i] = span > .1 ? Math.abs(angle(b.heading - a.heading)) / span : 0;
    }
  };
  return progressM => {
    if (!Number.isFinite(progressM)) return 0;
    const i = clamp(Math.round(progressM / spacingM), 0, count - 1), block = Math.floor(i / BLOCK);
    if (!known[block]) fill(block);
    return table[i]!;
  };
}
