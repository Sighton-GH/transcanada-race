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
  /** This far off the racing line the car is taken to follow its own lane, whose curvature is measured over laneSmoothM. */
  offLineFullM: 2, laneSmoothM: 60,
  /** Below the planned speed by this much it starts to ease the throttle; above it, brake per m/s over, at most maxBrake. */
  easeMps: 3, brakePerMps: .3, maxBrake: .8,
  /** Drifting out of a bend: this long before a wheel would leave the pavement it lifts off and brakes this much. */
  edgeS: .6, edgeBrake: .3,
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
  // Off the racing line the car follows its lane round a bend, which is sharper than the line: plan for the lane's own
  // curvature as far as the car is off the line, so a straight costs nothing in any lane and a real bend is still slowed for.
  const offLine = clamp(Math.abs(lateral - line.offsetAt(progressM)) / a.offLineFullM, 0, 1);
  const laneCurvature = (s: number) => {
    const from = route.sample(clamp(s - a.laneSmoothM / 2, 0, endM)), to = route.sample(clamp(s + a.laneSmoothM / 2, 0, endM));
    return Math.atan2(Math.sin(to.heading - from.heading), Math.cos(to.heading - from.heading)) / Math.max(1, to.chainage - from.chainage);
  };
  const curvatureAt = (s: number) => { const k = line.curvatureAt(s); return offLine > 0 ? k + (laneCurvature(s) - k) * offLine : k; };
  const plan = routeFollowingControl(state, route, {
    progressM, laneOffsetM: lateral, endM, grip, targetSpeedMps: def.boostedEnvelopeMps, topSpeedMps: def.boostedEnvelopeMps,
    cornerGripFraction: a.cornerGripFraction, cornerLimitG: a.cornerLimitG, cornerTaper: a.cornerTaper, brakeGripFraction: a.brakeGripFraction, previewMaxM: a.previewMaxM,
    sagLimitG: a.sagLimitG, crestLimitG: a.crestLimitG,
    // Being in another lane or changing lanes is the player's steering, not a bend: only the road ahead sets the speed.
    limitsForOwnSteering: false,
    path: {
      offsetAt: s => line.offsetAt(s), curvatureAt, widePerGMps: a.widePerGMps,
      outsideRoomAt: (s, rightHand) => { const h = route.sample(s).width / 2 - def.widthM / 2, o = line.offsetAt(s); return rightHand ? o + h : h - o; },
    },
  });
  const planned = plan.targetSpeedMps, over = speed - planned;
  // Running wide: the car slides toward the outside of the bend it is in, or left in the last second, and is about to
  // drop a wheel off the pavement. A lane change on a straight is the player's own.
  const travel = state.heading + Math.atan2(state.lateralSpeedMps, Math.max(6, speed)), drift = speed * Math.sin(travel - here.heading), now = laneCurvature(progressM), bend = Math.abs(now) > 3e-4 ? now : laneCurvature(progressM - speed);
  const wide = Math.abs(bend) > 3e-4 && drift * bend < 0 && Math.abs(lateral + drift * a.edgeS) + def.widthM / 2 > here.width / 2 && drift * lateral > 0;
  if (wide && over < a.edgeBrake / a.brakePerMps) return { input: { ...input, throttle: 0, nitro: false, brake: Math.max(input.brake, a.edgeBrake) }, plannedMps: planned, active: true };
  if (over <= -a.easeMps) return { input, plannedMps: planned, active: false };
  if (over <= 0) return { input: { ...input, throttle: input.throttle * clamp(-over / a.easeMps, 0, 1), nitro: false }, plannedMps: planned, active: true };
  return { input: { ...input, throttle: 0, nitro: false, brake: Math.max(input.brake, clamp(over * a.brakePerMps, 0, a.maxBrake)) }, plannedMps: planned, active: true };
}
