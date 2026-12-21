/**
 * Watch mode's driver (G08 Controls, G06 Physics, G09 Opponents): it drives the player's own car
 * so the owner can vet the road, the physics and the rivals without driving. It uses the rivals'
 * route follower (physical-agents.ts) and feeds the same VehicleInput the keyboard does, so the
 * car still moves only through the shared tyre and rigid-body model; nothing is placed by script.
 *
 * It aims for the car's top speed: full throttle, more of the tyre grip in bends and under braking
 * than a rival spends, nitro on straights, and passing slower cars (on a two-way road, in the
 * oncoming lane only where that lane is clear and the road ahead is straight). When the car is
 * stuck, facing the wrong way or off the road for a few seconds, it asks the game to put the car
 * back on the road, as the reset key does. It stops for fuel or a charge at the modelled stations
 * when it has to, as a player would (autopilot-pit.ts).
 */
import { routeFollowingControl, type RouteFollowerObstacle } from './physical-agents';
import { PitPlanner, energyLeft, energyService, PIT_PLAN, type PitPhase } from './autopilot-pit';
import { carriagewayLayout, twoWayLaneCentres } from '../world/carriageway';
import { stationLabel, stationSection, type FuelStation } from '../world/fuel-stations';
import { getVehicleDefinition, GRAVITY, VEHICLE_FIXED_DT } from '../vehicles';
import type { VehicleInput, VehicleState } from '../vehicles';
import type { WorldRoute } from '../world/route';

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const wrap = (n: number) => Math.atan2(Math.sin(n), Math.cos(n));

export const AUTOPILOT_PACE = {
  /** Lateral g planned in bends: min(tyreGrip * fraction, limit). A rival plans min(tyreGrip * .43, .55 g). */
  cornerGripFraction: .8, cornerLimitG: 1,
  /**
   * That limit eases to .6 g between 144 and 234 km/h. On the Hope road's km 9.5 bend (radius about 670 m), cars taking it
   * at 266-290 km/h with a 1 g plan ran over 2 m wide and the heavy ones spun into the barrier from the left lane.
   * With this taper and the room rule below (widePerGMps), all ten cars held both lanes entered at 266 and 310 km/h
   * (least 0.83 m to spare); without the taper the electric cars spun in the inside lane at 310 km/h.
   */
  cornerTaper: { fromMps: 40, toMps: 65, limitG: .6 },
  /** Braking g per unit road grip assumed before a bend or a stop (a rival assumes .36). */
  brakeGripFraction: .85,
  /** Bend preview reach: the stopping distance from its top speed, where a rival looks 220 m ahead. */
  previewMaxM: 2000,
  /**
   * Vertical g planned through a dip and over a crest. On the Hope road's sharpest dip (km 5.1) the heaviest
   * electric car bottomed out and was totalled at a held 200 km/h (about 1.7 g) but not at 180, and over the
   * same shape as a crest cars leave the road near 1 g. The preview samples miss part of the sharpest 10 m,
   * so these leave a margin.
   */
  sagLimitG: 1,
  crestLimitG: .8,
  /** Farthest steering aim point in metres (a rival aims at most 42 m ahead). */
  lookaheadMaxM: 42,
  /** Steering damping gains (a rival uses .055 and .2). */
  yawDampingGain: .055, slipSteerGain: .2,
  /**
   * How far it runs wide of its lane per g of lateral acceleration per m/s, measured on a skidpad: about .021 for the
   * lightest car, .037 for atlas-v16 and .05 for aurora-e. Bends are planned with the worst so that running wide stays
   * inside the room on the outside: the road edge, or a car alongside. On the Hope road's km 9.5 bend the left
   * (passing) lane has under 1.5 m beside the car.
   */
  widePerGMps: .05,
  /** Metres it keeps clear of the road edge or a car alongside when running wide. */
  bendClearanceM: .3,
  maxThrottle: 1,
  /** Following distance in seconds behind a car it cannot pass yet (a rival keeps .9 to 1.6 s). */
  headwayS: .8,
  /** Braking, in g per unit road grip, it allows for closing on a slower car: it arrives at that car's speed 4 m behind. */
  closingBrakeG: .55,
  /** Seconds of closing speed added to how far ahead it looks for a slower car, and for traffic in a lane it moves into. */
  closingLookS: 4,
  /** Lateral speed of a lane change; an abort back out of the oncoming lane is faster. */
  laneChangeMps: 2,
  abortLaneChangeMps: 3.5,
  /** Nitro starts when the planned speed is this far above the car's speed... */
  nitroStartMarginMps: 5,
  /** ...with at least this much nitro, below this engine temperature (heat limp starts at 110 C)... */
  nitroMinimum: 25,
  nitroMaxTemperatureC: 100,
  /** ...and the wheel nearly straight. */
  nitroMaxSteer: .12,
  /** Seconds to time out an oncoming-lane pass: the oncoming lane must be clear for this long at closing speed. */
  passTimeS: 9,
  /** The road must turn less than this over the passing distance before it uses the oncoming lane. */
  passMaxTurnRad: .12,
  /** Seconds stuck, wrong way round or off the road before asking to be put back on the road. */
  recoverAfterS: 5,
} as const;

export interface AutopilotLane { offsetM: number; oncoming: boolean }
/**
 * Lane centres (positive right), slow lane first: this direction's lanes then, on a two-way
 * undivided road, the oncoming lane next to the centre line as a passing lane; every lane of a
 * divided carriageway; or, on a road without a lane model, the lane the car starts in.
 */
export function autopilotLanes(route: WorldRoute, chainageM: number, divided: boolean): AutopilotLane[] {
  const width = route.sample(chainageM).width;
  if (route.undividedAt(chainageM)) {
    const lanes = twoWayLaneCentres(width), own = lanes.ours.map(offsetM => ({ offsetM, oncoming: false })), passing = lanes.theirs.at(-1);
    return passing === undefined ? own : [...own, { offsetM: passing, oncoming: true }];
  }
  if (route.undivided || divided) return carriagewayLayout(width).laneCentresM.map(offsetM => ({ offsetM, oncoming: false }));
  return [{ offsetM: Math.min(2.2, width * .23), oncoming: false }];
}

export interface AutopilotContext {
  progressM: number; endM: number; elapsedS: number;
  /** Road grip from the weather (VehicleEnvironment.grip). */
  grip?: number;
  /** Other road users, as PhysicalAgentCoordinator.obstacles; the player's own entry is skipped. */
  obstacles: readonly RouteFollowerObstacle[];
  /** One-way divided lane graph (isDividedLaneGraph), as the rivals use it. */
  divided: boolean;
  /** Fuel and charging stations along this route (stationsForRoute); without them it never stops for energy. */
  stations?: readonly FuelStation[];
}
export interface AutopilotStep {
  input: VehicleInput;
  targetSpeedMps: number; laneOffsetM: number;
  /** In the oncoming lane to pass. */
  passing: boolean;
  /** Stuck for AUTOPILOT_PACE.recoverAfterS: put the car back on the road (the reset key's recovery). */
  recover: boolean;
  /** From the route follower, for diagnostics: gap to the nearest car ahead in its path, sharpest bend planned for. */
  nearestGapM: number; curvaturePerM: number;
  /** Where it is in a fuel or charging stop, and the station. */
  pit: PitPhase | null; pitStationId: string | null;
  /** Ask for energy now, as the Support key does: at the pumps, or from the mobile support vehicle when nearly dry. */
  serviceRequest: 'stationary' | 'mobile' | null;
  /** A line for the driver when it decides to pull in. */
  notice: string | null;
}

export class Autopilot {
  private lane: { index: number; offsetM: number; heldUntilS: number; passing: boolean } | null = null;
  private nitro = false;
  private stuckS = 0;
  private lastTargetMps = Infinity;
  /** Fuel and charging stops; what it has measured about the car's use survives a reset. */
  readonly pit = new PitPlanner();
  /** Pulling over onto the shoulder beside the pumps, then merging back into the slow lane. */
  private toShoulder = false;
  private merging = false;
  reset(): void { this.lane = null; this.nitro = false; this.stuckS = 0; this.lastTargetMps = Infinity; this.pit.reset(); this.toShoulder = false; this.merging = false; }

  /** Inputs for one fixed physics tick of the player's car. */
  step(state: VehicleState, route: WorldRoute, context: AutopilotContext, dt = VEHICLE_FIXED_DT): AutopilotStep {
    const pace = AUTOPILOT_PACE, def = getVehicleDefinition(state.definitionId), speed = Math.max(0, state.speedMps);
    const here = route.sample(context.progressM);
    const lateral = (state.position.x - here.x) * Math.cos(here.heading) - (state.position.z - here.z) * Math.sin(here.heading);
    const lanes = autopilotLanes(route, context.progressM, context.divided);
    const others = context.obstacles.filter(other => other.id !== 'player');
    if (!this.lane) {
      let index = 0;
      lanes.forEach((lane, i) => { if (!lane.oncoming && Math.abs(lane.offsetM - lateral) < Math.abs(lanes[index]!.offsetM - lateral)) index = i; });
      this.lane = { index, offsetM: clamp(lateral, -here.width / 2, here.width / 2), heldUntilS: 0, passing: false };
    }
    const lane = this.lane, lastOwn = lanes.reduce((last, l, i) => l.oncoming ? last : i, 0);
    lane.index = Math.min(lane.index, lanes.length - 1);
    // A lane-count change (e.g. a divided section ending) never leaves it in an oncoming lane it did not choose.
    if (lanes[lane.index]!.oncoming && !lane.passing) lane.index = lastOwn;
    if (!lanes[lane.index]!.oncoming) lane.passing = false;

    const overlaps = (other: RouteFollowerObstacle, offsetM: number) => Math.abs(other.laneOffsetM - offsetM) <= (def.widthM + other.widthM) / 2 + .4;
    const halfLengths = (other: RouteFollowerObstacle) => (def.lengthM + other.lengthM) / 2;
    /** Same-direction traffic outside [-behind, ahead] and oncoming traffic beyond its closing distance. */
    const clear = (index: number, aheadM: number, oncomingS: number) => others.every(other => {
      if (!overlaps(other, lanes[index]!.offsetM)) return true;
      const gap = other.progressM - context.progressM;
      if (other.direction < 0) return gap < -halfLengths(other) - 5 || gap > halfLengths(other) + 40 + (speed + other.speedMps) * oncomingS;
      const behindM = 10 + Math.max(0, other.speedMps - speed) * 3;
      return gap > aheadM + Math.max(0, speed - other.speedMps) * pace.closingLookS || gap < -behindM - halfLengths(other);
    });
    const wanted = Math.min(this.lastTargetMps, def.boostedEnvelopeMps);
    /** Speed of the slowest same-direction car within reach ahead in a lane (Infinity when the lane is open). */
    const leadSpeed = (index: number) => others.reduce((slowest, other) => {
      const gap = other.progressM - context.progressM;
      return other.direction > 0 && overlaps(other, lanes[index]!.offsetM) && gap > 0 && gap < 40 + speed * 1.5 + Math.max(0, speed - other.speedMps) * pace.closingLookS
        ? Math.min(slowest, other.speedMps) : slowest;
    }, Infinity);
    const currentLeadMps = leadSpeed(lane.index), slowAhead = currentLeadMps < Math.min(wanted, speed + 1) - 1.5;
    const sightClear = () => {
      const distance = Math.min(700, 60 + speed * pace.passTimeS);
      for (let d = 25; d <= distance; d += 25) {
        const s = Math.min(context.endM, context.progressM + d), ahead = route.sample(s);
        if (Math.abs(wrap(ahead.heading - here.heading)) > pace.passMaxTurnRad || ahead.structure === 'tunnel' || !route.undividedAt(s)) return false;
      }
      return context.endM - context.progressM > distance;
    };
    // Energy: measure the use, decide about the next station, and advance a stop in progress.
    const brakeMps2 = Math.max(1.1, GRAVITY * clamp(context.grip ?? 1, .15, 1.2) * pace.brakeGripFraction), stations = context.stations ?? [];
    this.pit.observe(state, context.progressM);
    const wasPitting = this.pit.station !== null;
    const station = this.pit.plan(state, stations, context.progressM, context.endM, speed * speed / (2 * brakeMps2));
    const notice = station && !wasPitting
      ? `Autopilot: pulling in at ${stationLabel(station)} for ${energyService(state) === 'electric' ? 'a charge' : 'fuel'} (${Math.round(energyLeft(state).fraction * 100)}% left).` : null;
    const askStation = this.pit.update(state, route, context.progressM, lateral, context.elapsedS, dt);
    const pitting = this.pit.station !== null;
    if (!pitting) { this.toShoulder = false; this.merging = false; }
    let changeMps: number = pace.laneChangeMps;
    if (pitting && !lane.passing) {
      // Pulling in: no passing, and over to the slow lane as soon as it is clear.
      if (lane.index > 0 && context.elapsedS >= lane.heldUntilS && clear(lane.index - 1, 30, 0)) { lane.index--; lane.heldUntilS = context.elapsedS + 2; }
    } else if (lane.passing) {
      const index = lane.index;
      if (!clear(index, 0, 4)) { lane.index = lastOwn; lane.heldUntilS = context.elapsedS + 2; changeMps = pace.abortLaneChangeMps; }
      else if (context.elapsedS >= lane.heldUntilS && clear(lastOwn, 25 + speed * .5, 0)) { lane.index = lastOwn; lane.heldUntilS = context.elapsedS + 2; }
    } else if (context.elapsedS >= lane.heldUntilS) {
      const next = lane.index + 1 < lanes.length ? lanes[lane.index + 1]! : null;
      if (slowAhead && next && clear(lane.index + 1, 30, next.oncoming ? pace.passTimeS : 0) && (!next.oncoming || sightClear())) {
        lane.index++; lane.heldUntilS = context.elapsedS + (next.oncoming ? 2 : 3); lane.passing = next.oncoming;
      } else if (slowAhead && lane.index > 0 && clear(lane.index - 1, 30, 0) && leadSpeed(lane.index - 1) > currentLeadMps + 2) {
        // Boxed in on the left (or no lane to the left): pass on the right where that lane is moving faster.
        lane.index--; lane.heldUntilS = context.elapsedS + 3;
      } else if (!slowAhead && lane.index > 0 && clear(lane.index - 1, 45 + speed, 0)) { lane.index--; lane.heldUntilS = context.elapsedS + 4; }
    }
    if (!lanes[lane.index]!.oncoming) lane.passing = false;
    // The stop: onto the shoulder beside the pumps from the slow lane, then back once the slow lane is clear behind.
    const stopOffsetM = this.pit.stopOffsetM(route, def.widthM), inSlowLane = lane.index === 0 && Math.abs(lane.offsetM - lanes[0]!.offsetM) < .5;
    if (this.pit.phase === 'approach' && inSlowLane && station!.chainageM - context.progressM < PIT_PLAN.pullInFromM) this.toShoulder = true;
    // Kept out of the slow lane by traffic until too late: drive on and plan the next station, never stop in a lane.
    if (this.pit.phase === 'approach' && !this.toShoulder && station!.chainageM - context.progressM < PIT_PLAN.pullInFromM - PIT_PLAN.missAfterM) { this.pit.finish(); this.toShoulder = false; }
    if (this.pit.phase === 'leaving' && !this.merging && clear(0, 20, 0)) this.merging = true;
    const onShoulder = station !== null && (this.toShoulder || this.pit.phase === 'stopped') && !this.merging;
    const goal = onShoulder ? stopOffsetM : lanes[lane.index]!.offsetM, step = changeMps * dt;
    lane.offsetM += clamp(goal - lane.offsetM, -step, step);
    if (this.merging && Math.abs(lane.offsetM - lanes[0]!.offsetM) < .3 && Math.abs(lateral - lanes[0]!.offsetM) < .4) { this.pit.finish(); this.merging = false; }
    const section = stationSection(route.undivided)(here.width);
    const laneLimitsM = this.pit.station ? [section.leftEdgeM + def.widthM / 2 + .2, section.pavedRightM - def.widthM / 2 - .3] as [number, number] : undefined;

    // Room beside the car for running wide in a bend: to the road edge (on a two-way road, the centre line unless it is
    // passing) or to the near side of a car alongside or close ahead in that space.
    const goalM = goal, centre = route.undividedAt(context.progressM) && !lanes[lane.index]!.oncoming ? twoWayLaneCentres(here.width).centreLineM : null;
    let leftM = centre ?? -here.width / 2, rightM = laneLimitsM ? section.pavedRightM : here.width / 2;
    for (const other of others) {
      const gap = other.progressM - context.progressM;
      if (gap < -halfLengths(other) - 5 || gap > halfLengths(other) + 5 + speed * 2) continue;
      if (other.laneOffsetM < goalM && Math.abs(other.laneOffsetM - goalM) > (def.widthM + other.widthM) / 2 - .2) leftM = Math.max(leftM, other.laneOffsetM + other.widthM / 2);
      if (other.laneOffsetM > goalM && Math.abs(other.laneOffsetM - goalM) > (def.widthM + other.widthM) / 2 - .2) rightM = Math.min(rightM, other.laneOffsetM - other.widthM / 2);
    }
    const bendRoom = { leftM: goalM - leftM - def.widthM / 2 - pace.bendClearanceM, rightM: rightM - goalM - def.widthM / 2 - pace.bendClearanceM, widePerGMps: pace.widePerGMps };
    const stopM = this.pit.phase === 'approach' && this.toShoulder ? this.pit.station!.chainageM : this.pit.phase === 'stopped' ? context.progressM : undefined;
    const waitingToMerge = this.pit.phase === 'leaving' && !this.merging;
    // Pulling in: braked to pullInMps in the slow lane by pullInFromM before the pumps, as a driver slows before the turn-off.
    const pullInMps = this.pit.phase === 'approach'
      ? Math.sqrt(PIT_PLAN.pullInMps ** 2 + 2 * brakeMps2 * Math.max(0, this.pit.station!.chainageM - context.progressM - PIT_PLAN.pullInFromM)) : Infinity;
    const control = routeFollowingControl(state, route, {
      progressM: context.progressM, laneOffsetM: lane.offsetM, laneLimitsM, stopM,
      targetSpeedMps: Math.min(waitingToMerge ? PIT_PLAN.shoulderMps : this.merging ? PIT_PLAN.mergeMps : Infinity, pullInMps, def.boostedEnvelopeMps), topSpeedMps: def.boostedEnvelopeMps,
      endM: context.endM, grip: context.grip, maxThrottle: pace.maxThrottle, headwayS: pace.headwayS,
      cornerGripFraction: pace.cornerGripFraction, cornerLimitG: pace.cornerLimitG, cornerTaper: pace.cornerTaper, brakeGripFraction: pace.brakeGripFraction, previewMaxM: pace.previewMaxM,
      sagLimitG: pace.sagLimitG, crestLimitG: pace.crestLimitG, lookaheadMaxM: pace.lookaheadMaxM,
      yawDampingGain: pace.yawDampingGain, slipSteerGain: pace.slipSteerGain, bendRoom,
      closingBrakeMps2: GRAVITY * clamp(context.grip ?? 1, .15, 1.2) * pace.closingBrakeG, obstacles: others,
    });
    this.lastTargetMps = control.targetSpeedMps;
    const room = control.targetSpeedMps - speed;
    const pedalDown = control.input.throttle > .5 && control.input.brake < .02 && Math.abs(control.input.steer) < pace.nitroMaxSteer && state.temperatureC < pace.nitroMaxTemperatureC && !state.destroyed;
    this.nitro = pedalDown && !pitting && (this.nitro ? room > 1 && state.nitro > 0 : room > pace.nitroStartMarginMps && state.nitro >= pace.nitroMinimum && state.nitroCooldownS === 0);

    const headingError = Math.abs(wrap(here.heading - state.heading));
    const offRoad = Math.abs(lateral) > here.width / 2 + 4;
    const servicing = ['requested', 'approaching', 'connecting', 'transferring'].includes(state.service.phase) && state.service.mode === 'stationary';
    const stuck = !state.destroyed && !servicing && (offRoad || headingError > 1.6 || control.targetSpeedMps > 4 && speed < 1.5);
    this.stuckS = stuck ? this.stuckS + dt : 0;
    const recover = this.stuckS >= pace.recoverAfterS;
    if (recover) { this.stuckS = 0; this.lane = null; this.nitro = false; }
    const held = this.pit.phase === 'stopped' ? { throttle: 0, brake: 1 } : {};
    const serviceRequest = askStation ? 'stationary' as const : this.pit.wantsSupport(state, stations, context.progressM, context.endM) ? 'mobile' as const : null;
    return {
      input: { ...control.input, ...held, nitro: this.nitro, reverse: false, handbrake: false, performanceMode: true },
      targetSpeedMps: control.targetSpeedMps, laneOffsetM: lane.offsetM, passing: lane.passing, recover,
      nearestGapM: control.nearestGapM, curvaturePerM: control.curvaturePerM,
      pit: this.pit.phase, pitStationId: this.pit.station?.id ?? null, serviceRequest, notice,
    };
  }
}

