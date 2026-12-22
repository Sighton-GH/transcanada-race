/**
 * Flat-out corner assist (G06 Physics, G08 Controls): with the gas held down, the car eases off just enough for the bend
 * ahead, so a whole run on full throttle stays steerable. Most of the Hope road can be driven at a hypercar's top speed
 * on a full-width line, but about one sixth of it bends too sharply for any tyre at 400 km/h and more (Dec 21 2026:
 * 84.5% of the road takes 430 km/h at 1.2 g), so full throttle there would otherwise mean leaving the road whatever
 * the steering does. The assist plans from the same racing line as watch mode (racing-line.ts) with a little more grip
 * than the autopilot uses, lifts the throttle and nitro when the car is over that speed and brakes only for the excess.
 * It never acts while the player is braking or reversing, and the steering stays entirely the player's.
 */
import { routeFollowingControl } from './physical-agents';
import type { RacingLine } from './racing-line';
import { getVehicleDefinition } from '../vehicles';
import type { VehicleInput, VehicleState } from '../vehicles';
import type { WorldRoute } from '../world/route';

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

export const CORNER_ASSIST = {
  /** Lateral g planned: min(tyreGrip * fraction, limit), easing above 162 km/h. A little more than watch mode (.66, .9 g). */
  cornerGripFraction: .7, cornerLimitG: .95,
  cornerTaper: { fromMps: 45, toMps: 95, limitG: .75 },
  /** Running wide per g per m/s, as watch mode measures it, so a bend leaves room to the edge on its outside. */
  widePerGMps: .05,
  /** Braking per unit road grip assumed before a bend, and how far ahead it looks. */
  brakeGripFraction: .6, previewMaxM: 2000,
  /** Vertical g through dips and over crests (as the autopilot). */
  sagLimitG: 1, crestLimitG: .8,
  /** Below the planned speed by this much it starts to ease the throttle; above it, brake per m/s over, at most maxBrake. */
  easeMps: 3, brakePerMps: .3, maxBrake: .8,
} as const;

export interface CornerAssistResult { input: VehicleInput; plannedMps: number; active: boolean }

/** The player's inputs with the corner assist applied. */
export function cornerAssist(state: VehicleState, route: WorldRoute, line: RacingLine, progressM: number, endM: number, grip: number, input: VehicleInput): CornerAssistResult {
  const def = getVehicleDefinition(state.definitionId), speed = state.speedMps;
  if (input.throttle < .5 || input.brake > .05 || input.reverse || speed < 15 || state.destroyed) return { input, plannedMps: Infinity, active: false };
  const here = route.sample(progressM);
  // Facing well off the road's direction (turning round, a spin): leave the pedals alone.
  if (Math.abs(Math.atan2(Math.sin(here.heading - state.heading), Math.cos(here.heading - state.heading))) > 1) return { input, plannedMps: Infinity, active: false };
  const lateral = (state.position.x - here.x) * Math.cos(here.heading) - (state.position.z - here.z) * Math.sin(here.heading);
  const a = CORNER_ASSIST;
  // From where the car is, back towards the line, as a skilled driver would take it.
  const offset = lateral - line.offsetAt(progressM);
  const plan = routeFollowingControl(state, route, {
    progressM, laneOffsetM: lateral, endM, grip, targetSpeedMps: def.boostedEnvelopeMps, topSpeedMps: def.boostedEnvelopeMps,
    cornerGripFraction: a.cornerGripFraction, cornerLimitG: a.cornerLimitG, cornerTaper: a.cornerTaper, brakeGripFraction: a.brakeGripFraction, previewMaxM: a.previewMaxM,
    sagLimitG: a.sagLimitG, crestLimitG: a.crestLimitG,
    path: {
      offsetAt: s => line.offsetAt(s) + offset * clamp(1 - (s - progressM) / 150, 0, 1), curvatureAt: s => line.curvatureAt(s), widePerGMps: a.widePerGMps,
      outsideRoomAt: (s, rightHand) => { const h = route.sample(s).width / 2 - def.widthM / 2, o = line.offsetAt(s); return rightHand ? o + h : h - o; },
    },
  });
  const planned = plan.targetSpeedMps, over = speed - planned;
  if (over <= -a.easeMps) return { input, plannedMps: planned, active: false };
  if (over <= 0) return { input: { ...input, throttle: input.throttle * clamp(-over / a.easeMps, 0, 1), nitro: false }, plannedMps: planned, active: true };
  return { input: { ...input, throttle: 0, nitro: false, brake: Math.max(input.brake, clamp(over * a.brakePerMps, 0, a.maxBrake)) }, plannedMps: planned, active: true };
}
