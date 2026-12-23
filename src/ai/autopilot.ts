/**
 * Watch mode's driver (G08 Controls, G06 Physics, G09 Opponents): it drives the player's own car
 * so the owner can vet the road, the physics and the rivals without driving. It uses the rivals'
 * route follower (physical-agents.ts) and feeds the same VehicleInput the keyboard does, so the
 * car still moves only through the shared tyre and rigid-body model; nothing is placed by script.
 *
 * It drives flat out and ignores lane rules: full throttle and nitro up to the car's top speed, a racing line over
 * the whole road width (racing-line.ts) so bends are taken from the outside across the inside, more of the tyre grip
 * than a rival spends, and slower or oncoming cars dodged on whichever side has room instead of waiting behind them.
 * It only brakes for a car when no gap is left. After a bump, a spin, a block or the player handing control back
 * anywhere (off the road, stopped, facing the wrong way) it blends back onto the line from where the car is, turns
 * round or backs out when it has to, and only as a last resort asks the game to put the car back on the road, as the
 * reset key does. It stops for fuel or a charge at the modelled stations when it has to, as a player would
 * (autopilot-pit.ts); that stop uses the lanes.
 */
import { routeFollowingControl, type RouteFollowerControl, type RouteFollowerObstacle } from './physical-agents';
import { RacingLine } from './racing-line';
import { PitPlanner, energyLeft, energyService, PIT_PLAN, type PitPhase } from './autopilot-pit';
import { carriagewayLayout, twoWayLaneCentres } from '../world/carriageway';
import { stationLabel, stationSection, type FuelStation } from '../world/fuel-stations';
import { getVehicleDefinition, GRAVITY, SUPPORT_TRUCK, VEHICLE_FIXED_DT } from '../vehicles';
import type { VehicleDefinition, VehicleInput, VehicleState } from '../vehicles';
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
  /**
   * Seconds stuck, wrong way round or off the road (while turning round or backing out has not freed it) before it
   * asks to be put back on the road.
   */
  recoverAfterS: 10,
} as const;

/** Flat-out driving on the racing line, with no lanes (everything but the fuel stop). */
export const FLAT_OUT = {
  /** Metres the racing line keeps between the car's side and the road edge. */
  edgeMarginM: .9,
  /** More room to the edge per m/s of speed, as the car strays further from any line when it is faster. */
  edgeMarginPerMps: .012,
  /** Racing line solve spacing, metres. */
  lineSpacingM: 12,
  /**
   * Lateral g planned on the line: min(tyreGrip * fraction, limit), easing to taper.limitG between its two speeds.
   * Headless drives on the Hope road and the development road (tests/autopilot-measure.test.ts, Dec 21 2026): with
   * .78 / 1 g and no taper the heavy cars slid off in fast S-bends; these values kept all four cars tested on the road.
   */
  cornerGripFraction: .66, cornerLimitG: .9,
  cornerTaper: { fromMps: 45, toMps: 95, limitG: .75 },
  /** Braking planned before a bend, per unit road grip: less than in a straight stop, as it brakes while turning in. */
  brakeGripFraction: .4,
  /** Running wide of the line per g per m/s (measured for pure pursuit, see AUTOPILOT_PACE.widePerGMps). */
  widePerGMps: .05,
  /** Steering damping on the line: per rad/s of yaw-rate error and per radian of body slip (lane driving: .055, .2). */
  yawDampingGain: .1, slipSteerGain: .2,
  /** Body slip, in m/s sideways, beyond which it eases off until the tyres hold again. */
  slideFromMps: 3,
  /** A wheel carrying less than this share of its static load at speed: ease off by this much. */
  lightWheelShare: .5, lightWheelEaseMps: 6,
  /** How far ahead, in seconds of closing speed, it plans a dodge round a car; and the ramp of a dodge in seconds. */
  dodgeLookS: 6, dodgeRampS: 1.5,
  /** Seconds before meeting a car after which its passing side no longer changes, and how long a side is remembered. */
  dodgeSwapS: 1.5, sideMemoryS: 2.5,
  /** Gap kept to the side of a car it passes, beyond the two half widths: same direction, oncoming. */
  passClearM: 1.6, oncomingClearM: 1.4,
  /** Angle at which it closes on the line after a hand-back or a knock (from wherever the car is), and the limits m/s. */
  rejoinAngleRad: .2, rejoinMinMps: 1.5, rejoinMaxMps: 5,
  /** Speed cap while more than a metre off the road, so a knock onto the verge is not driven at full pace. */
  offRoadMps: 28,
  /** Facing more than this far from the way to the line while slow: turn round. */
  turnRoundRad: 1.75,
  /** Seconds not moving with the pedal down before backing out. */
  blockedS: 1,
  /** Backing out: at most this long, or this far, before driving forward again. */
  reverseS: 2.2, reverseM: 6,
  /** Turning and backing manoeuvres before it gives up and asks to be put back on the road. */
  maxManoeuvres: 8,
} as const;

/** Keep the path left of boundM (side -1) or right of it (side 1) from fromM to toM, easing in and out over rampM. */
interface Dodge { fromM: number; toM: number; boundM: number; side: -1 | 1; rampM: number }
type Manoeuvre = { phase: 'forward' | 'reverse'; timeS: number; stillS: number; x: number; z: number };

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
  if (route.twoWayAt(chainageM) || divided) return carriagewayLayout(width).laneCentresM.map(offsetM => ({ offsetM, oncoming: false }));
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
  /**
   * The game's mobile service truck can be called (the Support key's refuelling or charging truck): it then
   * refuels on the move from the truck, at the truck's pace in the slow lane, and stops at stations only as a
   * fallback. Without it, stations only.
   */
  supportTruck?: boolean;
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
  /** The racing line for this route and car (kept across a reset: it depends only on the road). */
  private line: { route: WorldRoute; id: string; line: RacingLine } | null = null;
  /** Offset from the line it is closing at the start (where the car was handed back or knocked to). */
  private rejoinM = 0;
  private rejoinFresh = true;
  /** The side (-1 left, 1 right) chosen to pass each car, so a dodge does not flip from step to step. */
  private readonly sides = new Map<string, { side: -1 | 1; seenS: number }>();
  private dodging = false;
  private manoeuvre: Manoeuvre | null = null;
  private manoeuvres = 0;
  private blockedS = 0;
  /** Speed cap while the car is sliding; rises again at 4 m/s each second once it grips. */
  private slipCapMps = Infinity;
  /** Manoeuvres since the last reset, for diagnostics and tests. */
  manoeuvreCount = 0;
  reset(): void {
    this.lane = null; this.nitro = false; this.stuckS = 0; this.lastTargetMps = Infinity; this.pit.reset(); this.toShoulder = false; this.merging = false;
    this.rejoinFresh = true; this.rejoinM = 0; this.sides.clear(); this.dodging = false; this.manoeuvre = null; this.manoeuvres = 0; this.blockedS = 0; this.slipCapMps = Infinity;
  }
  /** The racing line it drives on this route with this car. */
  racingLine(route: WorldRoute, def: VehicleDefinition): RacingLine {
    if (!this.line || this.line.route !== route || this.line.id !== def.id) {
      const half = def.widthM / 2 + FLAT_OUT.edgeMarginM;
      this.line = { route, id: def.id, line: new RacingLine(route, { spacingM: FLAT_OUT.lineSpacingM, limits: (_s, width) => width / 2 > half ? [half - width / 2, width / 2 - half] : [0, 0] }) };
    }
    return this.line.line;
  }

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
    const wantedTruck = this.pit.truckWanted;
    const station = this.pit.plan(state, stations, context.progressM, context.endM, speed * speed / (2 * brakeMps2), !!context.supportTruck);
    const callTruck = !!context.supportTruck && this.pit.followTruck(state, stations, context.progressM, context.endM);
    const notice = station && !wasPitting
      ? `Autopilot: pulling in at ${stationLabel(station)} for ${energyService(state) === 'electric' ? 'a charge' : 'fuel'} (${Math.round(energyLeft(state).fraction * 100)}% left).`
      : this.pit.truckWanted && !wantedTruck ? `Autopilot: low on ${energyService(state) === 'electric' ? 'charge' : 'fuel'} (${Math.round(energyLeft(state).fraction * 100)}% left), so it calls the ${energyService(state) === 'electric' ? 'charging' : 'refuelling'} truck.` : null;
    // Refuelling from the truck: in the slow lane at the truck's pace until it is done.
    const truckOnRoad = state.service.mode === 'mobile' && ['requested', 'approaching', 'connecting', 'transferring'].includes(state.service.phase);
    const refuelling = truckOnRoad || !!context.supportTruck && this.pit.truckWanted;
    const askStation = this.pit.update(state, route, context.progressM, lateral, context.elapsedS, dt);
    const pitting = this.pit.station !== null;
    // A station stop or the refuelling truck: the lane logic drives (slow lane, truck's pace); otherwise flat out.
    const laneDriving = pitting || refuelling;
    if (!laneDriving) {
      this.toShoulder = false; this.merging = false;
      // Flat out the lanes are not used; keep the lane state on the car so a fuel stop starts from where it is.
      let index = 0;
      lanes.forEach((l, i) => { if (!l.oncoming && Math.abs(l.offsetM - lateral) < Math.abs(lanes[index]!.offsetM - lateral)) index = i; });
      lane.index = index; lane.offsetM = clamp(lateral, -here.width / 2, here.width / 2); lane.passing = false; lane.heldUntilS = Math.max(lane.heldUntilS, context.elapsedS + 1);
    } else this.rejoinFresh = true;
    let changeMps: number = pace.laneChangeMps;
    if ((pitting || refuelling) && !lane.passing) {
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
    const section = stationSection(route.twoWayAt(context.progressM))(here.width);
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
    const control = !laneDriving ? this.flatOut(state, route, context, def, lateral, others, dt) : routeFollowingControl(state, route, {
      progressM: context.progressM, laneOffsetM: lane.offsetM, laneLimitsM, stopM,
      targetSpeedMps: Math.min(waitingToMerge ? PIT_PLAN.shoulderMps : this.merging ? PIT_PLAN.mergeMps : Infinity, refuelling ? SUPPORT_TRUCK.adviseSpeedMps : Infinity, pullInMps, def.boostedEnvelopeMps), topSpeedMps: def.boostedEnvelopeMps,
      endM: context.endM, grip: context.grip, maxThrottle: pace.maxThrottle, headwayS: pace.headwayS,
      cornerGripFraction: pace.cornerGripFraction, cornerLimitG: pace.cornerLimitG, cornerTaper: pace.cornerTaper, brakeGripFraction: pace.brakeGripFraction, previewMaxM: pace.previewMaxM,
      sagLimitG: pace.sagLimitG, crestLimitG: pace.crestLimitG, lookaheadMaxM: pace.lookaheadMaxM,
      yawDampingGain: pace.yawDampingGain, slipSteerGain: pace.slipSteerGain, bendRoom,
      closingBrakeMps2: GRAVITY * clamp(context.grip ?? 1, .15, 1.2) * pace.closingBrakeG, obstacles: others,
    });
    this.lastTargetMps = control.targetSpeedMps;
    const room = control.targetSpeedMps - speed;
    const pedalDown = control.input.throttle > .5 && control.input.brake < .02 && Math.abs(control.input.steer) < pace.nitroMaxSteer && state.temperatureC < pace.nitroMaxTemperatureC && !state.destroyed;
    this.nitro = pedalDown && !pitting && !refuelling && (this.nitro ? room > 1 && state.nitro > 0 : room > pace.nitroStartMarginMps && state.nitro >= pace.nitroMinimum && state.nitroCooldownS === 0);

    const headingError = Math.abs(wrap(here.heading - state.heading));
    const offRoad = Math.abs(lateral) > here.width / 2 + 4;
    const servicing = ['requested', 'approaching', 'connecting', 'transferring'].includes(state.service.phase) && state.service.mode === 'stationary';
    // Turning round or backing out when it is facing away from the road or held up by something it cannot steer round.
    let input: VehicleInput = { ...control.input };
    const manoeuvring = !pitting && !servicing && !state.destroyed ? this.manoeuvreStep(state, route, context, control, dt) : null;
    if (manoeuvring) input = manoeuvring; else if (pitting || servicing || state.destroyed) { this.manoeuvre = null; this.blockedS = 0; }
    const stuck = !state.destroyed && !servicing && (offRoad || headingError > 1.6 || control.targetSpeedMps > 4 && speed < 1.5);
    this.stuckS = stuck ? this.stuckS + dt : 0;
    const recover = this.stuckS >= pace.recoverAfterS || this.manoeuvres > FLAT_OUT.maxManoeuvres;
    if (recover) { this.stuckS = 0; this.lane = null; this.nitro = false; this.manoeuvre = null; this.manoeuvres = 0; this.blockedS = 0; this.rejoinFresh = true; this.sides.clear(); }
    if (manoeuvring) this.nitro = false;
    const held = this.pit.phase === 'stopped' ? { throttle: 0, brake: 1 } : {};
    const serviceRequest = askStation ? 'stationary' as const : callTruck || this.pit.wantsSupport(state, stations, context.progressM, context.endM) ? 'mobile' as const : null;
    const flatOffsetM = laneDriving ? lane.offsetM : lateral - control.laneErrorM;
    return {
      input: { ...input, ...held, nitro: this.nitro, reverse: input.reverse ?? false, handbrake: false, performanceMode: true },
      targetSpeedMps: control.targetSpeedMps, laneOffsetM: flatOffsetM, passing: laneDriving ? lane.passing : this.dodging, recover,
      nearestGapM: control.nearestGapM, curvaturePerM: control.curvaturePerM,
      pit: this.pit.phase, pitStationId: this.pit.station?.id ?? null, serviceRequest, notice,
    };
  }
  /** Flat out on the racing line: dodges round traffic and closes on the line from wherever the car is. */
  private flatOut(state: VehicleState, route: WorldRoute, context: AutopilotContext, def: VehicleDefinition, lateral: number, others: readonly RouteFollowerObstacle[], dt: number): RouteFollowerControl {
    const pace = AUTOPILOT_PACE, flat = FLAT_OUT, speed = Math.max(0, state.speedMps), progressM = context.progressM;
    const line = this.racingLine(route, def);
    // Solve the line well ahead of the car, so a chunk is never solved in the step that first needs it.
    line.offsetAt(Math.min(route.length, progressM + 1800));
    if (this.rejoinFresh) { this.rejoinM = clamp(lateral - line.offsetAt(progressM), -40, 40); this.rejoinFresh = false; }
    else {
      const rate = clamp(speed * Math.tan(flat.rejoinAngleRad), flat.rejoinMinMps, flat.rejoinMaxMps) * dt;
      this.rejoinM -= clamp(this.rejoinM, -rate, rate);
    }
    // Sliding (body slip beyond what a clean line at speed needs): ease off until the tyres hold again.
    const slipMps = Math.abs(state.lateralSpeedMps), slipFrom = flat.slideFromMps;
    if (slipMps > slipFrom) this.slipCapMps = Math.min(this.slipCapMps, speed - (slipMps - slipFrom) * 3);
    else this.slipCapMps = Math.min(def.boostedEnvelopeMps, Math.max(this.slipCapMps, speed) + 4 * dt);
    // A wheel going light at speed (the body pitching over a ripple in the road): ease off before the car takes off.
    const staticN = def.massKg * GRAVITY / 4, lightest = Math.min(...Object.values(state.wheels).map(wheel => wheel.normalLoadN));
    if (speed > 50 && lightest < staticN * flat.lightWheelShare) this.slipCapMps = Math.min(this.slipCapMps, speed - flat.lightWheelEaseMps);
    const dodges: Dodge[] = [];
    const dodged = (s: number, offset: number) => {
      let o = offset;
      for (const d of dodges) {
        const before = d.fromM - s, after = s - d.toM, t = before > 0 ? 1 - before / d.rampM : after > 0 ? 1 - after / (d.rampM * .8) : 1;
        const w = t <= 0 ? 0 : t * t * (3 - 2 * t);
        if (w > 0 && (d.side < 0 ? o > d.boundM : o < d.boundM)) o += (d.boundM - o) * w;
      }
      return o;
    };
    // At speed the car strays further from any line, so the line keeps more room to the edge as it goes faster.
    const speedMarginM = speed * flat.edgeMarginPerMps;
    const edgeAt = (s: number) => Math.max(0, route.sample(s).width / 2 - def.widthM / 2 - flat.edgeMarginM - speedMarginM);
    const shaped = (s: number) => { const e = edgeAt(s); return clamp(dodged(s, line.offsetAt(s)), -e, e); };
    const planned = (s: number) => shaped(s) + this.rejoinM;
    /** Second derivative of an offset along the road, which adds to the path's curvature (positive turns right). */
    const bend = (s: number, offset: (s: number) => number) => (offset(s + 20) - 2 * offset(s) + offset(s - 20)) / 400;
    const halfLengths = (other: RouteFollowerObstacle) => (def.lengthM + other.lengthM) / 2;
    // Cars it will reach within dodgeLookS, nearest meeting first: where it meets each, and whether the line hits it there.
    const rampM = Math.max(25, speed * flat.dodgeRampS);
    const meetings = others.flatMap(other => {
      const gap = other.progressM - progressM, alongside = Math.abs(gap) <= halfLengths(other) + 1;
      // Just passed a car it dodged: keep the dodge where that car is, so the path eases back over the ramp
      // instead of snapping back to the line the moment the car falls behind.
      if (gap < -halfLengths(other) - 1) return this.sides.has(other.id) && gap > -halfLengths(other) - 6 - rampM * .8 ? [{ other, timeS: 0, meetM: other.progressM }] : [];
      const closing = speed - other.speedMps * other.direction;
      if (!alongside && closing < .5) return [];
      const timeS = alongside ? 0 : (gap - halfLengths(other)) / closing;
      return timeS > flat.dodgeLookS ? [] : [{ other, timeS, meetM: Math.min(context.endM, progressM + speed * timeS) }];
    }).sort((a, b) => a.timeS - b.timeS);
    const near = new Set<string>();
    // A gap is no use when another car would be in it as it gets there.
    const filled = (other: RouteFollowerObstacle, goalM: number) => others.some(o => o.id !== other.id && Math.abs(o.progressM - other.progressM) < halfLengths(o) + 25
      && Math.abs(o.laneOffsetM - goalM) < (def.widthM + o.widthM) / 2 + .3);
    for (const { other, meetM, timeS } of meetings) {
      near.add(other.id);
      const clearM = (def.widthM + other.widthM) / 2 + (other.direction < 0 ? flat.oncomingClearM : flat.passClearM);
      // Where it meets the car and where the car is now: the line must clear it over that whole stretch.
      const span = [meetM, (meetM + other.progressM) / 2, other.progressM], at = planned(meetM), e = edgeAt(meetM), low = -e, high = e;
      if (!this.sides.has(other.id) && span.every(m => Math.abs(planned(m) - other.laneOffsetM) >= clearM)) continue;
      const left = other.laneOffsetM - clearM, right = other.laneOffsetM + clearM, leftOk = left >= low - .3, rightOk = right <= high + .3;
      let side = this.sides.get(other.id)?.side;
      // Once chosen, the side changes only with time to spare: a late swap across the road throws the car sideways.
      if (side === undefined || (side < 0 ? !leftOk : !rightOk) && (leftOk || rightOk) && timeS > flat.dodgeSwapS) {
        const leftFree = leftOk && !filled(other, left), rightFree = rightOk && !filled(other, right);
        const nearer: -1 | 1 = Math.abs(left - at) <= Math.abs(right - at) ? -1 : 1;
        side = leftFree && rightFree ? nearer : leftFree ? -1 : rightFree ? 1 : leftOk && rightOk ? nearer : leftOk ? -1 : rightOk ? 1 : (low - left < right - high ? -1 : 1);
      }
      this.sides.set(other.id, { side, seenS: context.elapsedS });
      const goal = clamp(side < 0 ? left : right, low, high);
      dodges.push({ fromM: Math.min(meetM, other.progressM) - halfLengths(other) - 4, toM: Math.max(meetM, other.progressM) + halfLengths(other) + 6, boundM: goal, side, rampM });
    }
    // Kept a little after a car drops out of reach (it matched speed for a moment), so the side does not flip back.
    for (const [id, chosen] of this.sides) if (!near.has(id) && context.elapsedS - chosen.seenS > flat.sideMemoryS) this.sides.delete(id);
    this.dodging = dodges.length > 0;
    const roadHalf = (s: number) => route.sample(s).width / 2 - def.widthM / 2;
    const offRoad = Math.abs(lateral) > route.sample(progressM).width / 2 + 1;
    return routeFollowingControl(state, route, {
      progressM, laneOffsetM: lateral, endM: context.endM, grip: context.grip, maxThrottle: pace.maxThrottle, headwayS: pace.headwayS,
      targetSpeedMps: Math.min(offRoad ? flat.offRoadMps : def.boostedEnvelopeMps, this.slipCapMps), topSpeedMps: def.boostedEnvelopeMps,
      cornerGripFraction: flat.cornerGripFraction, cornerLimitG: flat.cornerLimitG, cornerTaper: flat.cornerTaper, brakeGripFraction: flat.brakeGripFraction, previewMaxM: pace.previewMaxM,
      sagLimitG: pace.sagLimitG, crestLimitG: pace.crestLimitG, lookaheadMaxM: pace.lookaheadMaxM,
      yawDampingGain: flat.yawDampingGain, slipSteerGain: flat.slipSteerGain,
      closingBrakeMps2: GRAVITY * clamp(context.grip ?? 1, .15, 1.2) * pace.closingBrakeG, obstacles: others,
      path: {
        // The line's curvature, corrected where a dodge or the edge margin bends the path away from the line.
        offsetAt: planned, curvatureAt: s => line.curvatureAt(s) + bend(s, shaped) - bend(s, s => line.offsetAt(s)), widePerGMps: flat.widePerGMps,
        // An increasing heading turns right, so the bend's outside is on the left.
        outsideRoomAt: (s, rightHand) => { const o = planned(s), h = roadHalf(s); return rightHand ? o + h : h - o; },
      },
    });
  }

  /**
   * Turning round or backing out. Returns the inputs while a manoeuvre runs, otherwise null. It starts one when the
   * car is slow and facing more than turnRoundRad away from the way back to the line (handed back the wrong way, or
   * spun), or when it has had the pedal down for blockedS without moving (nosed into a barrier, wedged on a car).
   */
  private manoeuvreStep(state: VehicleState, route: WorldRoute, context: AutopilotContext, control: RouteFollowerControl, dt: number): VehicleInput | null {
    const flat = FLAT_OUT, speed = state.speedMps;
    const aimM = Math.min(context.endM, context.progressM + 14), aim = route.sample(aimM), offset = this.line ? this.line.line.offsetAt(aimM) : 0;
    const ax = aim.x + Math.cos(aim.heading) * offset - state.position.x, az = aim.z - Math.sin(aim.heading) * offset - state.position.z;
    const turn = wrap(Math.atan2(ax, az) - state.heading), way = turn >= 0 ? 1 : -1;
    const wantsToMove = control.targetSpeedMps > 4;
    this.blockedS = wantsToMove && Math.abs(speed) < 1 ? this.blockedS + dt : 0;
    let m = this.manoeuvre;
    if (!m) {
      if (Math.abs(turn) > flat.turnRoundRad && Math.abs(speed) < 8) m = { phase: 'forward', timeS: 0, stillS: 0, x: state.position.x, z: state.position.z };
      else if (this.blockedS > flat.blockedS) m = { phase: 'reverse', timeS: 0, stillS: 0, x: state.position.x, z: state.position.z };
      else return null;
      this.manoeuvre = m; this.manoeuvres++; this.manoeuvreCount++; this.blockedS = 0;
    }
    m.timeS += dt;
    m.stillS = Math.abs(speed) < .6 ? m.stillS + dt : 0;
    const switchTo = (phase: Manoeuvre['phase']) => { this.manoeuvre = { phase, timeS: 0, stillS: 0, x: state.position.x, z: state.position.z }; this.manoeuvres++; this.manoeuvreCount++; };
    if (m.phase === 'forward') {
      // Done once it faces the line and is rolling: the line follower takes over from here.
      if (Math.abs(turn) < .45 && speed > 1.5) { this.manoeuvre = null; this.rejoinFresh = true; return null; }
      if (m.timeS > .6 && m.stillS > .7) switchTo('reverse');
      else if (speed < -.5) return { throttle: 0, brake: 1, steer: way, reverse: false };
      else return { throttle: Math.abs(turn) > 1 ? .45 : .6, brake: 0, steer: way, reverse: false };
    }
    const mr = this.manoeuvre!;
    if (mr.phase === 'reverse') {
      const backedM = Math.hypot(state.position.x - mr.x, state.position.z - mr.z);
      if (mr.timeS > flat.reverseS || backedM > flat.reverseM || mr.timeS > .8 && mr.stillS > .8 && speed > -.3) { switchTo('forward'); return { throttle: 0, brake: 1, steer: way, reverse: false }; }
      // Still rolling forward: stop first. Backing up with the wheel the other way swings the nose towards the line.
      if (speed > .8) return { throttle: 0, brake: 1, steer: -way, reverse: false };
      return { throttle: .6, brake: 0, steer: Math.abs(turn) > .2 ? -way : 0, reverse: true };
    }
    return null;
  }
}
