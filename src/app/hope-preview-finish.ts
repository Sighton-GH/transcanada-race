import { routeFollowingControl, type RouteFollowerObstacle } from '../ai/physical-agents';
import { addRivalHistory } from '../ai/rivals';
import { awardFinish, campaignWallet, getStandings, type CampaignState } from '../race';
import { getVehicleDefinition, limpFactors, VEHICLE_FIXED_DT, type VehicleInput, type VehicleState } from '../vehicles';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import { HOPE_COLLISION_CAP_M, HOPE_SCORING_CHAINAGE_M as line, validateRoute, type RouteProjection, type WorldRoute } from '../world/route';
import { streamingDemand } from './swept-collision-span';
import { formatRaceResult, summariseRace, type ResultVehicle } from '../race/results';
import { racePlaces, raceFinish, RACE_SECTIONS, type RaceSection } from '../race/legs';
import { INTERVAL_CHECKPOINT_M as INTERVAL_M } from '../race/checkpoints';
/** Where the car is brought to rest beyond the line, and the stopping zone around it. */
const TARGET_PAST_M = 62, REST_FROM_M = 20, REST_TO_M = 72;
/** The race finish: paved road kept free at the end of the run-out, and the braking (m/s² on dry road) that has to fit in it. */
const RUN_OUT_RESERVE_M = 20, RUN_OUT_BRAKING_MPS2 = 7;

/** One scored finish line: the Hope preview line at Douglas Street, or a race leg's line. */
interface FinishLine {
  line: number;
  /** Canonical station at local route zero (interval checkpoints are canonical multiples of 10 km). */
  offsetM: number;
  /** Last named place checkpoint before the line, if any (local metres). */
  lastPlaceM: number;
  /** Farthest past the line the car may come to rest. */
  restToM: number;
  /** The run-out is long enough to race to the line and brake after it: slow before it only as much as the run-out needs. */
  runOut: boolean;
  /** Objective while slowing past the line, on arrival, and the place named in results. */
  slowing: string; arrived: string; place: string; resultLabel: string; rivalDetail: string; interruption: string;
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
/** Local chainage of the last interval checkpoint before the line and of the next one beyond it. */
function intervalsAround(f: FinishLine): { last: number; next: number } {
  const lastCanonical = Math.floor((f.line + f.offsetM) / INTERVAL_M) * INTERVAL_M;
  return { last: lastCanonical - f.offsetM, next: lastCanonical + INTERVAL_M - f.offsetM };
}

function onPavement(vehicle: VehicleState, p: RouteProjection): boolean {
  const def = getVehicleDefinition(vehicle.definitionId);
  const yaw = vehicle.heading - p.sample.heading;
  const footprint = (def.widthM * Math.abs(Math.cos(yaw)) + def.lengthM * Math.abs(Math.sin(yaw))) / 2;
  return !vehicle.destroyed && p.distance + footprint <= p.sample.width / 2 &&
    Math.abs(vehicle.position.y - p.sample.y - ROAD_SURFACE_RISE_M - def.cogHeightM) < .6 &&
    Object.values(vehicle.wheels).every(wheel => wheel.grounded);
}

/**
 * Over the race's line on the road: the middle of the car is on the pavement and it is on or just above it. A wheel over the
 * edge line or a hop on a crest at speed still counts, as on any race track; only coming to rest needs the whole car on the road.
 * The Hope preview, driven through at town speed, keeps the stricter rule.
 */
function acrossRoad(vehicle: VehicleState, p: RouteProjection, f: FinishLine): boolean {
  return !f.runOut ? onPavement(vehicle, p) : !vehicle.destroyed && p.distance <= p.sample.width / 2 && Math.abs(vehicle.position.y - p.sample.y - ROAD_SURFACE_RISE_M - getVehicleDefinition(vehicle.definitionId).cogHeightM) < 1.5;
}

function atRest(vehicle: VehicleState, p: RouteProjection, f: FinishLine): boolean {
  return p.chainage >= f.line + REST_FROM_M && p.chainage <= f.line + f.restToM &&
    Math.hypot(vehicle.speedMps, vehicle.lateralSpeedMps, vehicle.verticalSpeedMps ?? 0) < .15 &&
    onPavement(vehicle, p);
}

/** Every checkpoint before the line was reached in order, and none beyond it. */
function checkpoints(state: CampaignState, f: FinishLine): boolean {
  const { last, next } = intervalsAround(f);
  return near(state.checkpointM, Math.max(last, f.lastPlaceM)) && near(state.nextCheckpointM, next);
}

function interrupted(state: CampaignState, f: FinishLine): false {
  state.status = 'restart-required';
  state.finishTimeS = null;
  state.finishRank = null;
  state.story.objective = f.interruption;
  return false;
}

const HOPE_FINISH: FinishLine = {
  line, offsetM: 0, lastPlaceM: 0, restToM: REST_TO_M, runOut: false, slowing: 'Hope • Slowing to a stop on Water Avenue.', arrived: 'Arrived in Hope.', place: 'Hope',
  resultLabel: `Hope preview complete at Douglas Street, km ${(line / 1000).toFixed(3)}`, rivalDetail: 'Crossed the Hope preview line at Douglas Street.',
  interruption: 'The Hope finish requires a forward crossing on the road and room to stop. Restore your last checkpoint.',
};

/** Preview timing only. All racers use the same fixed-tick clock at Douglas Street.
 * No production coverage, national finish or cinematic is enabled by this controller.
 */
export class HopePreviewFinish {
  private settledTicks = 0;
  private blockedTicks = 0;
  private readonly approachingRivals = new Set<string>();

  private readonly target: number;
  private constructor(private readonly route: WorldRoute, private readonly f: FinishLine = HOPE_FINISH) { this.target = f.line + TARGET_PAST_M; }

  /** The scoring line, local chainage. */
  get line(): number { return this.f.line; }

  static create(route: WorldRoute, developmentHandoff: boolean): HopePreviewFinish | null {
    if (!developmentHandoff || route.id !== 'nrn-bc-hope-offline-v1' || route.length !== HOPE_COLLISION_CAP_M || route.data.chapterFinish) return null;
    // Check the source knots without assigning release chapter metadata to the pilot.
    validateRoute({...route.data, chapterFinish: {kind: 'hope-water-avenue', scoringChainageM: line}});
    return new HopePreviewFinish(route);
  }

  /**
   * The same timing, slowing and stopping rules at the race finish: the line of the last section
   * of the joined race route (src/race/legs.ts), whose chainage is national chainage.
   */
  static forRace(route: WorldRoute, sections: readonly RaceSection[] = RACE_SECTIONS): HopePreviewFinish {
    const finish = raceFinish(sections), at = finish.chainageM, name = finish.name;
    if (route.data.chapterFinish || !(at > 0 && route.length - at >= REST_TO_M + 20)) throw new Error(`The ${name} finish needs paved run-out on the route`);
    const places = racePlaces(sections).filter(place => place.startM < at);
    const from = sections[0]!.leg.from;
    return new HopePreviewFinish(route, {
      line: at, offsetM: 0, lastPlaceM: places.at(-1)?.startM ?? 0, restToM: route.length - at - RUN_OUT_RESERVE_M, runOut: true,
      slowing: `${name} • Slowing to a stop past the line.`, arrived: `Arrived in ${name}.`, place: name,
      resultLabel: `${from} to ${name} complete at ${finish.detail}, km ${(at / 1000).toFixed(3)}`,
      rivalDetail: `Crossed the ${name} line (${finish.detail}).`,
      interruption: `The ${name} finish requires a forward crossing on the road and room to stop. Restore your last checkpoint.`,
    });
  }

  resetDwell(): void { this.settledTicks = this.blockedTicks = 0; }

  beforeStep(state: CampaignState, vehicle: VehicleState, p: RouteProjection, grip: number, input: VehicleInput,
    actors: ReadonlyMap<string, VehicleState>): VehicleInput {
    this.approachingRivals.clear();
    for (const rival of state.rivals) {
      if (rival.progressM >= this.f.line - 3 && rival.progressM < this.f.line && rival.finishTimeS === null) this.approachingRivals.add(rival.id);
    }
    const demand = streamingDemand(vehicle, p, grip, 1);
    const a = demand.brakingDecelerationMps2;
    // Leave a second of reserve. Do not use a span clipped at the package cap.
    let envelope = Math.sqrt(a * a + 2 * a * Math.max(0, this.target - p.chainage)) - a;
    if (this.f.runOut) {
      // The race is timed at the line, so the car keeps its speed until real braking has to start to stop inside the run-out.
      const def = getVehicleDefinition(vehicle.definitionId), braking = Math.min(RUN_OUT_BRAKING_MPS2 * Math.min(1, grip), .6 * def.maxBrakeForceN * limpFactors(vehicle.damage).brakes / def.massKg);
      envelope = Math.sqrt(2 * braking * Math.max(0, this.f.line + this.f.restToM - TARGET_PAST_M / 4 - p.chainage));
    }
    if (state.status !== 'finale') {
      if (demand.velocityMps <= envelope) return input;
      return {...input, throttle: 0, nitro: false, cruiseToggle: false,
        brake: Math.max(input.brake, Math.min(1, .25 + (demand.velocityMps - envelope) * .25))};
    }
    vehicle.cruiseActive = false;
    vehicle.cruiseIntegral = 0;
    const obstacles: RouteFollowerObstacle[] = [];
    for (const [id, actor] of actors) {
      const def = getVehicleDefinition(actor.definitionId);
      const other = this.route.project(actor.position.x, actor.position.z, p.chainage, 200);
      if (other.distance > other.sample.width) continue;
      obstacles.push({id, progressM: other.chainage, laneOffsetM: other.lateral,
        direction: Math.cos(actor.heading - other.sample.heading) >= 0 ? 1 : -1,
        speedMps: Math.max(0, actor.speedMps), lengthM: def.lengthM, widthM: def.widthM});
    }
    // Beside or closing on a slower car in the right lane, stay on the passing side until it is behind; an oncoming car there wins.
    const own = getVehicleDefinition(vehicle.definitionId), beside = (o: RouteFollowerObstacle, m: number) => Math.abs(o.laneOffsetM - m) < (own.widthM + o.widthM) / 2 + .25;
    const soon = (o: RouteFollowerObstacle) => { const gap = o.progressM - p.chainage, closing = vehicle.speedMps - o.speedMps * (o.direction ?? 1); return gap > -(own.lengthM + o.lengthM) / 2 - 3 && gap < 6 + Math.max(0, closing) * 3; };
    const passing = obstacles.some(o => o.direction === 1 && soon(o) && beside(o, 1.55) && !beside(o, p.lateral)) && !obstacles.some(o => o.direction === -1 && soon(o) && beside(o, p.lateral));
    return routeFollowingControl(vehicle, this.route, {progressM: p.chainage, laneOffsetM: passing ? p.lateral : 1.55,
      targetSpeedMps: Math.min(12, envelope), endM: this.route.length, stopM: this.target, ...(this.f.runOut ? { brakeGripFraction: .7 } : {}), grip, obstacles}).input;
  }

  /** After shared physics, validated campaign progress, damage and checkpoint processing. */
  afterStep(state: CampaignState, vehicle: VehicleState, before: RouteProjection, after: RouteProjection,
    physicalRivalIds: ReadonlySet<string>): boolean {
    for (const rival of state.rivals) {
      if (rival.status !== 'racing' || rival.progressM < this.f.line) continue;
      if (rival.finishTimeS !== null) {
        // Continue past the line until the shared controller brakes near the end.
        if (rival.progressM > this.f.line + REST_FROM_M && Math.abs(rival.speedMps) < .15) rival.status = 'finished';
        continue;
      }
      if (!this.approachingRivals.has(rival.id) || !near(rival.checkpointM, intervalsAround(this.f).last) || rival.speedMps <= 0) continue;
      if (physicalRivalIds.has(rival.id)) {
        const p = this.route.project(rival.vehicle.position.x, rival.vehicle.position.z, rival.progressM, 10);
        if (!acrossRoad(rival.vehicle, p, this.f) || Math.cos(rival.vehicle.heading - p.sample.heading) <= 0) continue;
      }
      rival.finishTimeS = state.elapsedS;
      addRivalHistory(rival, 'finish', this.f.rivalDetail);
    }
    if (state.status === 'restart-required' || state.status === 'coverage-end') {
      state.finishTimeS = null;
      this.resetDwell();
      return false;
    }
    if (state.status === 'racing' && before.chainage < this.f.line && after.chainage >= this.f.line) {
      const forward = streamingDemand(vehicle, after, 1, 0).velocityMps;
      if (!acrossRoad(vehicle, after, this.f) || vehicle.speedMps <= 0 || forward <= 0 ||
          after.chainage - before.chainage > forward * VEHICLE_FIXED_DT * 1.75 + .05 ||
          Math.abs(state.progressM - after.chainage) > .1 ||
          (state.mode === 'campaign' && (!checkpoints(state, this.f) || state.validatedProgressM < this.f.line))) return interrupted(state, this.f);
      state.status = 'finale';
      state.story.objective = this.f.slowing;
      if (state.mode === 'campaign') state.finishTimeS = state.elapsedS;
      this.resetDwell();
      return false;
    }
    if (state.status !== 'finale' || state.paused) {
      this.resetDwell();
      return false;
    }
    if (after.chainage < this.f.line || after.chainage > this.f.line + this.f.restToM) return interrupted(state, this.f);
    if (!atRest(vehicle, after, this.f)) {
      this.settledTicks = 0;
      // A blocked lane, depleted car or zero speed limiter cannot leave the player
      // waiting forever under the automatic controller. Retain the actual recovery.
      this.blockedTicks = Math.abs(vehicle.speedMps) < .15 ? this.blockedTicks + 1 : 0;
      if (this.blockedTicks * VEHICLE_FIXED_DT >= 10) return interrupted(state, this.f);
      return false;
    }
    this.blockedTicks = 0;
    if (++this.settledTicks * VEHICLE_FIXED_DT < 1) return false;
    if (state.mode === 'campaign') {
      state.finishRank = getStandings(state).findIndex(row => row.id === 'player') + 1;
      state.status = 'finished';
      awardFinish(campaignWallet(state), state.finishRank, state.rivals.length + 1);
    } else {
      state.status = 'coverage-end';
    }
    state.story.objective = this.f.arrived;
    return true;
  }

  validateRestore(state: CampaignState, vehicle: VehicleState): void {
    if (state.status !== 'finale' && state.status !== 'finished') {
      if (state.finishTimeS !== null || state.finishRank !== null || state.status === 'cinematic') {
        throw new Error(`Unexpected finish data before ${this.f.place}.`);
      }
      return;
    }
    const p = this.route.project(vehicle.position.x, vehicle.position.z, state.progressM, 100);
    const scored = state.mode === 'campaign';
    if (p.chainage < this.f.line || p.chainage > this.f.line + this.f.restToM || Math.abs(state.progressM - p.chainage) > .1 || !(state.status === 'finale' ? acrossRoad(vehicle, p, this.f) : onPavement(vehicle, p)) ||
        (scored ? !checkpoints(state, this.f) || state.finishTimeS === null || state.finishTimeS <= 0 || state.finishTimeS > state.elapsedS ||
          state.validatedProgressM < this.f.line : state.finishTimeS !== null) ||
        (state.status === 'finished' ? !scored || state.elapsedS - state.finishTimeS! < 1 - 1e-8 || !atRest(vehicle, p, this.f) ||
          state.finishRank !== getStandings(state).findIndex(row => row.id === 'player') + 1 : state.finishRank !== null)) {
      throw new Error(`The saved ${this.f.place} finish is inconsistent. Restore a recovery checkpoint.`);
    }
  }

  result(state: CampaignState, vehicle?: ResultVehicle): string | undefined {
    if (state.status === 'finished' && state.finishRank && state.finishTimeS !== null) {
      // G14.06: rank, time, distance, peak speed, energy, damage and retries from the campaign ledger.
      return `${this.f.resultLabel} • ${formatRaceResult(summariseRace(state, vehicle))}.`;
    }
    if (state.status === 'coverage-end' && state.mode === 'free-drive' && state.progressM >= this.f.line + REST_FROM_M && state.progressM <= this.f.line + this.f.restToM) {
      return this.f === HOPE_FINISH ? 'You reached Hope and stopped safely on Water Avenue. Free drive has no race result.' : `You reached ${this.f.place} and stopped safely past the line. Free drive has no race result.`;
    }
  }
}
