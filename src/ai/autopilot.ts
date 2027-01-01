import {mergeClearance} from './haul';
import {VergePlanner,type VergeProbe,type Bypass} from './verge';
import { besideQueue, clearLane, openCarriageway, shoulderLine } from './scene-line';
/**
 * Watch mode's driver (G08 Controls, G06 Physics, G09 Opponents): it drives the player's own car
 * so the owner can vet the road, the physics and the rivals without driving. It feeds the same VehicleInput the
 * keyboard does, so the car still moves only through the shared tyre and rigid-body model, with the grip and power a
 * player has; nothing is placed by script.
 *
 * It drives flat out and ignores lane rules (flat-out.ts): the whole paved width, as fast as the tyres, the springs
 * over crests and dips, and the traffic allow, steered 120 times a second from the bends ahead. After a bump, a spin,
 * a block or the player handing control back anywhere (off the road, stopped, facing the wrong way) it joins its line
 * again from where the car is, turns round or backs out when it has to, and only as a last resort asks the game to put
 * the car back on the road, as the reset key does. It stops for fuel or a charge at the modelled stations when it has
 * to, as a player would (autopilot-pit.ts); that stop uses the lanes and the rivals' route follower.
 */
import { eastHasExtra } from '../world/lane-survey';
import { CLOSURE_DRIVING, type LaneClosures } from './lane-closures';
import { routeFollowingControl, type RouteFollowerControl, type RouteFollowerObstacle } from './physical-agents';
import { FlatOutDriver, standing, type FlatOutStep } from './flat-out';
import { RacingLine } from './racing-line';
import { PitPlanner, energyLeft, energyService, PIT_PLAN, type AutopilotMoney, type PitPhase, type PoliceView } from './autopilot-pit';
import { carriagewayLayout, twoWayLaneCentres } from '../world/carriageway';
import { stationLabel, stationSection, type FuelStation } from '../world/fuel-stations';
import { getVehicleDefinition, GRAVITY, helpedDefinition, SUPPORT_TRUCK, VEHICLE_FIXED_DT } from '../vehicles';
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
  /** ...and stops with this much left: run dry it neither works nor refills for four seconds. */
  nitroKeep: 1,
  nitroMaxTemperatureC: 100,
  /** ...and the wheel nearly straight. */
  nitroMaxSteer: .12,
  /** Seconds to time out an oncoming-lane pass: the oncoming lane must be clear for this long at closing speed. */
  passTimeS: 9,
  /** The road must turn less than this over the passing distance before it uses the oncoming lane. */
  passMaxTurnRad: .12,
  /**
   * Share of the tyres' grip a bend over the passing distance may ask for at the speed the pass is done at
   * (v^2 * curvature <= grip). A heading-change limit alone let a pass start on a bend no car could hold at
   * 370 km/h: at km 563 the car ran wide out of the oncoming lane and off the road.
   */
  passBendGrip: .85,
  /** Metres between the two road samples that give the bend at each point of the passing distance. */
  passBendM: 25,
  /**
   * Seconds stuck, wrong way round or off the road (while turning round or backing out has not freed it) before it
   * asks to be put back on the road.
   */
  recoverAfterS: 10,
} as const;

/** Around the flat-out driving itself, which has its own settings (flat-out.ts, flat-out-line.ts, flat-out-steering.ts). */
export const FLAT_OUT = {
  /** The line shown to a player with corner help: metres between the car's side and the road edge, and its solve spacing. */
  edgeMarginM: .9, lineSpacingM: 12,
  /** The lane logic takes over for a fuel stop at this speed, this far before the place where the car pulls in. */
  laneMps: 30, laneLeadM: 300,
  /** Told to hold this speed or less (AutopilotContext.maxMps), it keeps to the lanes and overtakes as traffic does, instead of using the whole road. */
  calmMps: 130 / 3.6,
  /** Facing more than this far from the way to the line while slow: turn round. */
  turnRoundRad: 1.75,
  /** Seconds not moving with the pedal down before backing out. */
  blockedS: 1,
  /** Held up this long right behind a standing car, it backs up until it has room to steer round it. */
  heldS: 1.5, backRoomM: 18,
  /** Backing out: at most this long, or this far, before driving forward again. */
  reverseS: 2.2, reverseM: 6,
  /** Turning and backing manoeuvres before it gives up and asks to be put back on the road. */
  maxManoeuvres: 8,
} as const;

type Manoeuvre = { phase: 'forward' | 'reverse' | 'back-up'; timeS: number; stillS: number; x: number; z: number };

export interface AutopilotLane { offsetM: number; oncoming: boolean }
/**
 * Lane centres (positive right), slow lane first: this direction's lanes then, on a two-way
 * undivided road, the oncoming lane next to the centre line as a passing lane; every lane of a
 * divided carriageway; or, on a road without a lane model, the lane the car starts in.
 */
export function autopilotLanes(route: WorldRoute, chainageM: number, divided: boolean): AutopilotLane[] {
  const width = route.sample(chainageM).width;
  if (route.undividedAt(chainageM)) {
    const lanes = twoWayLaneCentres(width, eastHasExtra(route, chainageM)), own = lanes.ours.map(offsetM => ({ offsetM, oncoming: false })), passing = lanes.theirs.at(-1);
    return passing === undefined ? own : [...own, { offsetM: passing, oncoming: true }];
  }
  if (route.twoWayAt(chainageM) || divided || route.hasOppositeCarriageway(chainageM)) return carriagewayLayout(width).laneCentresM.map(offsetM => ({ offsetM, oncoming: false }));
  return [{ offsetM: Math.min(2.2, width * .23), oncoming: false }];
}

export interface AutopilotContext {
  verge?:VergeProbe;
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
  /** What it can tell about the police, for when to refuel; without it, it refuels whenever it is low. */
  police?: PoliceView;
  /** Share of the autopilot's extra grip in the physics now (autodrive-help.ts); it plans with it once it has all of it. */
  autodriveHelp?: number;
  /** The player's money and what things cost; it then pays, plans its fuel by it and has the car repaired. */
  money?: AutopilotMoney;
  /** Roadworks and crash scenes of this drive. */
  laneClosures?: LaneClosures;
  /** The speed the player set for it; without it, it drives as fast as it can. */
  maxMps?: number;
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
  /** Have the car's damage and wear repaired now, as the Repair key does; false stops the work. */
  repair: boolean;
  /** End the truck's call: the police are too close and there is enough on board. */
  cancelService: boolean;
  /** Why it is not refuelling yet though it is low, for the HUD; null otherwise. */
  energyNote: string | null;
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
  private repairing = false;
  /** The racing line for this route and car (kept across a reset: it depends only on the road). */
  private line: { route: WorldRoute; id: string; line: RacingLine } | null = null;
  /** Drives everything but the fuel stop. */
  private readonly driver = new FlatOutDriver();
  private dodging = false;
  /** The lane logic is driving, for a fuel stop. */
  private verge=new VergePlanner();
  private inLane = false;
  private manoeuvre: Manoeuvre | null = null;
  private manoeuvres = 0;
  private blockedS = 0;
  private heldS = 0;
  /** Manoeuvres since the last reset, for diagnostics and tests. */
  manoeuvreCount = 0;
  reset(): void {
    this.verge=new VergePlanner();
    this.lane = null; this.nitro = false; this.stuckS = 0; this.lastTargetMps = Infinity; this.pit.reset(); this.toShoulder = false; this.merging = false;
    this.driver.reset(); this.dodging = false; this.inLane = false; this.manoeuvre = null; this.manoeuvres = 0; this.blockedS = 0; this.heldS = 0;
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
    // Past roadworks or a crash the lanes that are shut do not count; where one lane serves both directions, it is the lane.
    const all = autopilotLanes(route, context.progressM, context.divided), closures = context.laneClosures, sharedM = closures?.sharedLaneM(context.progressM, lateral, true);
    const open = sharedM !== undefined ? [{ offsetM: sharedM, oncoming: false }] : closures ? all.filter(l => l.oncoming || closures.openLaneM(context.progressM, l.offsetM, 320) === l.offsetM) : all, lanes = open.some(l => !l.oncoming) ? open : all;
    const others = context.obstacles.filter(other => other.id !== 'player');
    // Whoever is ahead at a shared lane is about to move across into it as well: keep behind, in both lanes.
    if (sharedM !== undefined) others.push(...others.filter(o => o.direction > 0 && o.standOffM === undefined && Math.abs(o.laneOffsetM - sharedM) > .5 && o.progressM > context.progressM && o.progressM < context.progressM + 60 && closures!.sharedLaneM(o.progressM) !== undefined).map(o => ({ ...o, laneOffsetM: sharedM })));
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
      return context.endM - context.progressM > distance && this.bendHoldable(route, context, speed, distance);
    };
    // Energy: measure the use, decide about the next station, and advance a stop in progress.
    const brakeMps2 = Math.max(1.1, GRAVITY * clamp(context.grip ?? 1, .15, 1.2) * pace.brakeGripFraction), stations = context.stations ?? [];
    this.pit.money = context.money ?? null;
    this.repairing = this.pit.wantsRepair(state, this.repairing);
    this.pit.observe(state, context.progressM);
    const wasPitting = this.pit.station !== null;
    const wantedTruck = this.pit.truckWanted, waited = this.pit.waiting;
    const station = this.pit.plan(state, stations, context.progressM, context.endM, speed * speed / (2 * brakeMps2), !!context.supportTruck, !!context.police?.pursued);
    const callTruck = !!context.supportTruck && this.pit.followTruck(state, context.progressM, context.endM, context.police);
    const electric = energyService(state) === 'electric', energy = electric ? 'charge' : 'fuel', left = `${Math.round(energyLeft(state).fraction * 100)}%`, truck = electric ? 'charging truck' : 'refuelling truck';
    const why = { low: `low on ${energy} (${left} left), so it calls the ${truck}`, gap: `a gap in the police, so it calls the ${truck} now (${left} left)`, floor: `only ${left} ${energy} left, so it calls the ${truck}, police or not`,
      quiet: `it is quiet, so it takes on ${energy} before the police are back (${left} left)`, patrol: `a patrol ahead, so it slows down and takes on ${energy} while it goes by (${left} left)` };
    const notice = station && !wasPitting ? `Autopilot: pulling in at ${stationLabel(station)} for ${electric ? 'a charge' : 'fuel'} (${left} left).`
      : this.pit.breakOff ? `Autopilot: the police are close, so it breaks off with ${left} ${energy} on board.`
      : this.pit.truckWanted && !wantedTruck ? `Autopilot: ${why[this.pit.reason]}.`
      : this.pit.waiting && !waited ? `Autopilot: ${left} ${energy} left, but the police are too close to slow down. It waits for a gap.` : null;
    // Refuelling from the truck: in the slow lane at the truck's pace until it is done.
    const truckOnRoad = !this.pit.breakOff && state.service.mode === 'mobile' && ['requested', 'approaching', 'connecting', 'transferring'].includes(state.service.phase);
    const refuelling = truckOnRoad || !!context.supportTruck && this.pit.truckWanted;
    const askStation = this.pit.update(state, route, context.progressM, lateral, context.elapsedS, dt);
    const pitting = this.pit.station !== null;
    // A station stop or the refuelling truck: the flat-out driver slows down first, then the lane logic takes over (slow lane, truck's pace).
    const stopping = pitting || refuelling, heldMps = context.maxMps ?? Infinity, calm = !stopping && heldMps <= FLAT_OUT.calmMps + .01, slowToMps = !stopping ? heldMps : Math.min(heldMps, Math.min(refuelling ? SUPPORT_TRUCK.adviseSpeedMps : Infinity,
      this.pit.phase === 'approach' ? Math.sqrt(FLAT_OUT.laneMps ** 2 + 2 * brakeMps2 * Math.max(0, this.pit.station!.chainageM - context.progressM - PIT_PLAN.pullInFromM - FLAT_OUT.laneLeadM)) : pitting ? 0 : Infinity));
    this.inLane = stopping && (this.inLane || speed <= FLAT_OUT.laneMps + 4 && slowToMps <= FLAT_OUT.laneMps + 4) || calm && (this.inLane || speed <= heldMps + 4);
    const laneDriving = this.inLane;
    // Past roadworks and crashes: its pace there, and a stop at the line while somebody is still coming through a shared lane.
    const waitM = closures?.stopM(context.progressM, 1, speed, lateral, true);
    const bypass=!laneDriving&&!stopping&&closures&&(context.grip??1)>=.8?
      (context.verge&&this.verge.choose(route,closures.scenes,context.progressM,def.widthM,context.verge))??
      shoulderLine(route,closures.scenes,context.progressM,def.widthM)??
      clearLane(closures.scenes,context.progressM,s=>waitM===undefined&&closures.signals(s).ours):undefined;
    const lanesOpen = !laneDriving&&!stopping&&closures&&(context.grip??1)>=.8&&openCarriageway(closures.scenes,context.progressM,others);
    const sceneMps = Math.min(bypass||lanesOpen?Infinity:closures?.limitMps(context.progressM, 1, 'autopilot') ?? Infinity, bypass&&besideQueue(route,bypass,context.progressM,others)?Infinity:closures?.queueMps(context.progressM, speed, 'player', others, 'autopilot') ?? Infinity, waitM === undefined ? Infinity : Math.sqrt(2 * 5 * Math.max(0, waitM - context.progressM - .5)));
    if (!laneDriving) {
      this.toShoulder = false; this.merging = false;
      // Flat out the lanes are not used; keep the lane state on the car so a fuel stop starts from where it is.
      let index = 0;
      lanes.forEach((l, i) => { if (!l.oncoming && Math.abs(l.offsetM - lateral) < Math.abs(lanes[index]!.offsetM - lateral)) index = i; });
      lane.index = index; lane.offsetM = clamp(lateral, -here.width / 2, here.width / 2); lane.passing = false; lane.heldUntilS = Math.max(lane.heldUntilS, context.elapsedS + 1);
    } else this.driver.reset();
    let changeMps: number = pace.laneChangeMps;
    if (laneDriving && !calm && !lane.passing) {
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
    const spaceForStop=station===null||!others.some(other=>{
      if(!overlaps(other,stopOffsetM)&&!(this.pit.phase==='leaving'&&overlaps(other,lanes[0]!.offsetM)))return false;
      const gap=other.progressM-context.progressM;
      const closing=(speed-other.direction*other.speedMps)*Math.sign(gap);
      return Math.abs(gap)<mergeClearance(closing,halfLengths(other),context.grip??1);
    });
    if (this.pit.phase === 'approach' && spaceForStop && inSlowLane && station!.chainageM - context.progressM < PIT_PLAN.pullInFromM) this.toShoulder = true;
    // Kept out of the slow lane by traffic until too late: drive on and plan the next station, never stop in a lane.
    if (this.pit.phase === 'approach' && !this.toShoulder && station!.chainageM - context.progressM < PIT_PLAN.pullInFromM - PIT_PLAN.missAfterM) { this.pit.finish(); this.toShoulder = false; }
    if (this.pit.phase === 'leaving' && !this.merging && spaceForStop && clear(0, 20, 0)) this.merging = true;
    const onShoulder = station !== null && (this.toShoulder || this.pit.phase === 'stopped') && !this.merging;
    const goal = onShoulder ? stopOffsetM : lanes[lane.index]!.offsetM, step = changeMps * dt;
    lane.offsetM += clamp(goal - lane.offsetM, -step, step);
    if (this.merging && Math.abs(lane.offsetM - lanes[0]!.offsetM) < .3 && Math.abs(lateral - lanes[0]!.offsetM) < .4) { this.pit.finish(); this.merging = false; }
    const section = stationSection(route.twoWayAt(context.progressM))(here.width);
    const laneLimitsM = this.pit.station ? [section.leftEdgeM + def.widthM / 2 + .2, section.pavedRightM - def.widthM / 2 - .3] as [number, number] : undefined;

    // Room beside the car for running wide in a bend: to the road edge (on a two-way road, the centre line unless it is
    // passing) or to the near side of a car alongside or close ahead in that space.
    const goalM = goal, centre = route.undividedAt(context.progressM) && !lanes[lane.index]!.oncoming ? twoWayLaneCentres(here.width, eastHasExtra(route, context.progressM)).centreLineM : null;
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
    // Switched on among the cones, or pushed in there: out to the open lane, slowly and when it is free.
    const leave = closures?.leave({ id: 'player', progressM: context.progressM, laneOffsetM: lateral, widthM: def.widthM, lengthM: def.lengthM, speedMps: speed }, others, CLOSURE_DRIVING.standOffM);
    // Waiting its turn at a shared lane: in its own lane, so whoever comes through has room. Caught out while passing somebody, it stops early and creeps over.
    const waiting = waitM !== undefined && waitM - context.progressM < 320 && route.twoWayAt(context.progressM), ownM = waiting ? twoWayLaneCentres(here.width, eastHasExtra(route, context.progressM)).ours.reduce((best, m) => Math.abs(m - lateral) < Math.abs(best - lateral) ? m : best) : 0;
    const over = waiting && Math.abs(lateral - ownM) > 1, beside = over && others.some(o => o.standOffM === undefined && overlaps(o, ownM) && Math.abs(o.progressM - context.progressM) < halfLengths(o) + 2);
    const control = waiting && !leave ? routeFollowingControl(state, route, { progressM: context.progressM, laneOffsetM: beside ? lateral : ownM, endM: context.endM, grip: context.grip, obstacles: others.filter(o => o.standOffM === undefined),
      targetSpeedMps: over && !beside && context.progressM < waitM ? Math.max(3, Math.min(sceneMps, Math.sqrt(10 * Math.max(0, waitM - 15 - context.progressM)))) : sceneMps })
      : leave ? routeFollowingControl(state, route, { progressM: context.progressM, laneOffsetM: leave.laneM, targetSpeedMps: leave.free ? CLOSURE_DRIVING.leaveMps : 0, endM: context.endM, grip: context.grip, obstacles: others.filter(other => other.standOffM === undefined) })
      : !laneDriving ? this.flatOut(state, route, context, lateral, others, Math.min(slowToMps, sceneMps),bypass) : routeFollowingControl(state, route, {
      progressM: context.progressM, laneOffsetM: lane.offsetM, laneLimitsM, stopM,
      targetSpeedMps: Math.min(waitingToMerge ? PIT_PLAN.shoulderMps : this.merging ? PIT_PLAN.mergeMps : Infinity, refuelling ? SUPPORT_TRUCK.adviseSpeedMps : Infinity, pullInMps, sceneMps, heldMps, def.boostedEnvelopeMps), topSpeedMps: def.boostedEnvelopeMps,
      endM: context.endM, grip: context.grip, maxThrottle: pace.maxThrottle, headwayS: pace.headwayS,
      cornerGripFraction: pace.cornerGripFraction, cornerLimitG: pace.cornerLimitG, cornerTaper: pace.cornerTaper, brakeGripFraction: pace.brakeGripFraction, previewMaxM: pace.previewMaxM,
      sagLimitG: pace.sagLimitG, crestLimitG: pace.crestLimitG, lookaheadMaxM: pace.lookaheadMaxM,
      yawDampingGain: pace.yawDampingGain, slipSteerGain: pace.slipSteerGain, bendRoom,
      closingBrakeMps2: GRAVITY * clamp(context.grip ?? 1, .15, 1.2) * pace.closingBrakeG, obstacles: others,
    });
    this.lastTargetMps = control.targetSpeedMps;
    const room = control.targetSpeedMps - speed;
    const pedalDown = control.input.throttle > .5 && control.input.brake < .02 && Math.abs(control.input.steer) < pace.nitroMaxSteer && state.temperatureC < pace.nitroMaxTemperatureC && !state.destroyed;
    this.nitro = pedalDown && !calm && !pitting && !refuelling && (this.nitro ? room > 1 && state.nitro > pace.nitroKeep : room > pace.nitroStartMarginMps && state.nitro >= pace.nitroMinimum && state.nitroCooldownS === 0);

    const headingError = Math.abs(wrap(here.heading - state.heading));
    const offRoad = Math.abs(lateral) > here.width / 2 + 4;
    const servicing = ['requested', 'approaching', 'connecting', 'transferring'].includes(state.service.phase) && state.service.mode === 'stationary';
    // Turning round or backing out when it is facing away from the road or held up by something it cannot steer round.
    let input: VehicleInput = { ...control.input };
    const manoeuvring = !leave && !waiting && !pitting && !servicing && !state.destroyed ? this.manoeuvreStep(state, route, context, control, dt) : null;
    if (manoeuvring) input = manoeuvring; else if (pitting || servicing || state.destroyed) { this.manoeuvre = null; this.blockedS = 0; this.heldS = 0; }
    const stuck = !state.destroyed && !servicing && (offRoad || headingError > 1.6 || control.targetSpeedMps > 4 && speed < 1.5);
    // Still rolling out on open ground, it is on its way back: that gets more time than a car that is held.
    this.stuckS = stuck ? this.stuckS + dt * (offRoad && headingError <= 1.6 && speed > 3 ? .35 : 1) : 0;
    const recover = this.stuckS >= pace.recoverAfterS || this.manoeuvres > FLAT_OUT.maxManoeuvres;
    if (recover) { this.stuckS = 0; this.lane = null; this.nitro = false; this.manoeuvre = null; this.manoeuvres = 0; this.blockedS = 0; this.heldS = 0; this.driver.reset(); }
    if (manoeuvring) this.nitro = false;
    const held = this.pit.phase === 'stopped' ? { throttle: 0, brake: 1 } : {};
    const serviceRequest = askStation ? 'stationary' as const : callTruck || this.pit.wantsSupport(state, stations, context.progressM, context.endM) ? 'mobile' as const : null;
    const flatOffsetM = laneDriving ? lane.offsetM : lateral - control.laneErrorM;
    return {
      input: { ...input, ...held, nitro: this.nitro, reverse: input.reverse ?? false, handbrake: false, performanceMode: true },
      targetSpeedMps: control.targetSpeedMps, laneOffsetM: flatOffsetM, passing: laneDriving ? lane.passing : this.dodging, recover,
      nearestGapM: control.nearestGapM, curvaturePerM: control.curvaturePerM,
      pit: this.pit.phase, pitStationId: this.pit.station?.id ?? null, serviceRequest, repair: this.repairing, notice, cancelService: this.pit.breakOff,
      energyNote: this.pit.waiting ? `${electric ? 'CHARGE' : 'FUEL'} ${left} · WAITING FOR A GAP IN THE POLICE` : null,
    };
  }
  /** Flat out: the fastest path and speed the tyres and the traffic allow (flat-out.ts). */
  private flatOut(state: VehicleState, route: WorldRoute, context: AutopilotContext, lateral: number, others: readonly RouteFollowerObstacle[], maxMps: number,bypass?:Bypass): FlatOutStep {
    // A shared closure ahead: its one open lane is the only way through, at any speed.
    const shared = context.laneClosures?.scenes.find(s => s.shared && context.progressM > s.taperFromM - 260 && context.progressM < s.endM + 20);
    const laneRange = shared ? { fromM: shared.taperFromM - 120, toM: shared.endM + 10, offsetM: shared.openLaneM } : undefined;
    const step = this.driver.step(state, route, { progressM: context.progressM, endM: context.endM, elapsedS: context.elapsedS, grip: (context.grip??1)*(bypass?.vergeM ? .8 : 1), obstacles: others, maxMps, bypass, laneRange, helped: (context.autodriveHelp ?? 0) >= 1 }, lateral);
    this.dodging = step.dodging;
    return step;
  }

  /**
   * Turning round or backing out. Returns the inputs while a manoeuvre runs, otherwise null. It starts one when the
   * car is slow and facing more than turnRoundRad away from the way back to the line (handed back the wrong way, or
   * spun), or when it has had the pedal down for blockedS without moving (nosed into a barrier, wedged on a car).
   */
  /** Whether every bend over the next `distance` metres can be held at `speed`: v^2 * curvature <= a share of the grip. */
  private bendHoldable(route: WorldRoute, context: AutopilotContext, speed: number, distance: number): boolean {
    const pace = AUTOPILOT_PACE, heldMps2 = GRAVITY * clamp(context.grip ?? 1, .15, 1.2) * pace.passBendGrip;
    for (let d = 25; d <= distance; d += 25) {
      const s = Math.min(context.endM, context.progressM + d), a = route.sample(s), b = route.sample(Math.min(context.endM, s + pace.passBendM));
      if (speed * speed * Math.abs(wrap(b.heading - a.heading)) / pace.passBendM > heldMps2) return false;
    }
    return true;
  }
  private manoeuvreStep(state: VehicleState, route: WorldRoute, context: AutopilotContext, control: RouteFollowerControl, dt: number): VehicleInput | null {
    const flat = FLAT_OUT, speed = state.speedMps;
    const aimM = Math.min(context.endM, context.progressM + 14), aim = route.sample(aimM), offset = this.driver.roadLine(route, helpedDefinition(getVehicleDefinition(state.definitionId), (context.autodriveHelp ?? 0) >= 1 ? 1 : 0)).offsetAt(aimM);
    const ax = aim.x + Math.cos(aim.heading) * offset - state.position.x, az = aim.z - Math.sin(aim.heading) * offset - state.position.z;
    const turn = wrap(Math.atan2(ax, az) - state.heading), way = turn >= 0 ? 1 : -1;
    const wantsToMove = control.targetSpeedMps > 4;
    this.blockedS = wantsToMove && Math.abs(speed) < 1 ? this.blockedS + dt : 0;
    // Right behind a standing car there is no room to steer out: back up first, unless someone is close behind.
    const def = getVehicleDefinition(state.definitionId), here = route.sample(context.progressM), lateral = (state.position.x - here.x) * Math.cos(here.heading) - (state.position.z - here.z) * Math.sin(here.heading);
    let aheadM = Infinity, behindM = Infinity;
    for (const other of context.obstacles) {
      if (other.id === 'player' || Math.abs(other.laneOffsetM - lateral) > (def.widthM + other.widthM) / 2 + .3) continue;
      const gap = Math.abs(other.progressM - context.progressM) - (def.lengthM + other.lengthM) / 2;
      if (other.progressM < context.progressM) behindM = Math.min(behindM, gap - Math.max(0, other.speedMps * other.direction) * 3); else if (standing(other)) aheadM = Math.min(aheadM, gap);
    }
    // Across a road that is shut there is nothing to gain: wait.
    const half = here.width / 2 - def.widthM / 2, open = () => { for (let o = -half; o <= half; o += .4) if (context.obstacles.every(other => other.id === 'player' || Math.abs(other.laneOffsetM - o) > (def.widthM + other.widthM) / 2 + .3 || other.progressM < context.progressM || other.progressM - context.progressM > flat.backRoomM + 15)) return true; return false; };
    this.heldS = aheadM < flat.backRoomM - 2 && Math.abs(speed) < 1 && behindM > 4 && open() ? this.heldS + dt : 0;
    let m = this.manoeuvre;
    if (m?.phase === 'back-up') {
      if (aheadM < flat.backRoomM && behindM > 2.5 && (m.timeS += dt) < 9) return speed > .5 ? { throttle: 0, brake: 1, steer: 0, reverse: false } : { throttle: .4, brake: 0, steer: clamp(-turn * 2, -1, 1), reverse: true };
      if (speed < -.3) return { throttle: 0, brake: 1, steer: 0, reverse: false };
      this.manoeuvre = null; this.blockedS = 0; this.heldS = 0; this.driver.reset(); return null;
    }
    if (!m && this.heldS > flat.heldS && Math.abs(turn) < 1) {
      this.manoeuvre = { phase: 'back-up', timeS: 0, stillS: 0, x: state.position.x, z: state.position.z }; this.manoeuvreCount++;
      return { throttle: 0, brake: 1, steer: 0, reverse: false };
    }
    if (!m) {
      if (Math.abs(turn) > flat.turnRoundRad && Math.abs(speed) < 8) m = { phase: 'forward', timeS: 0, stillS: 0, x: state.position.x, z: state.position.z };
      else if (this.blockedS > flat.blockedS) m = { phase: 'reverse', timeS: 0, stillS: 0, x: state.position.x, z: state.position.z };
      else return null;
      this.manoeuvre = m; this.manoeuvres++; this.manoeuvreCount++; this.blockedS = 0; this.heldS = 0;
    }
    m.timeS += dt;
    m.stillS = Math.abs(speed) < .6 ? m.stillS + dt : 0;
    const switchTo = (phase: Manoeuvre['phase']) => { this.manoeuvre = { phase, timeS: 0, stillS: 0, x: state.position.x, z: state.position.z }; this.manoeuvres++; this.manoeuvreCount++; };
    if (m.phase === 'forward') {
      // Done once it faces the line and is rolling: the line follower takes over from here.
      if (Math.abs(turn) < .45 && speed > 1.5) { this.manoeuvre = null; this.driver.reset(); return null; }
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
