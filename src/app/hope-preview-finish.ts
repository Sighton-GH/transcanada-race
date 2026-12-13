import { routeFollowingControl, type RouteFollowerObstacle } from '../ai/physical-agents';
import { addRivalHistory } from '../ai/rivals';
import { getStandings, type CampaignState } from '../race';
import { getVehicleDefinition, VEHICLE_FIXED_DT, type VehicleInput, type VehicleState } from '../vehicles';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import { HOPE_COLLISION_CAP_M, HOPE_SCORING_CHAINAGE_M as line, validateRoute, type RouteProjection, type WorldRoute } from '../world/route';
import { streamingDemand } from './swept-collision-span';
import { formatRaceResult, summariseRace, type ResultVehicle } from '../race/results';

const target = line + 62;

function onPavement(vehicle: VehicleState, p: RouteProjection): boolean {
  const def = getVehicleDefinition(vehicle.definitionId);
  const yaw = vehicle.heading - p.sample.heading;
  const footprint = (def.widthM * Math.abs(Math.cos(yaw)) + def.lengthM * Math.abs(Math.sin(yaw))) / 2;
  return !vehicle.destroyed && p.distance + footprint <= p.sample.width / 2 &&
    Math.abs(vehicle.position.y - p.sample.y - ROAD_SURFACE_RISE_M - def.cogHeightM) < .6 &&
    Object.values(vehicle.wheels).every(wheel => wheel.grounded);
}

function atRest(vehicle: VehicleState, p: RouteProjection): boolean {
  return p.chainage >= line + 20 && p.chainage <= line + 72 &&
    Math.hypot(vehicle.speedMps, vehicle.lateralSpeedMps, vehicle.verticalSpeedMps ?? 0) < .15 &&
    onPavement(vehicle, p);
}

function checkpoints(state: CampaignState): boolean {
  return state.checkpointM === 150_000 && state.nextCheckpointM === 175_000;
}

function interrupted(state: CampaignState): false {
  state.status = 'restart-required';
  state.finishTimeS = null;
  state.finishRank = null;
  state.story.objective = 'The Hope finish requires a forward crossing on the road and room to stop. Restore your last checkpoint.';
  return false;
}

/** Preview timing only. All racers use the same fixed-tick clock at Douglas Street.
 * No production coverage, national finish or cinematic is enabled by this controller.
 */
export class HopePreviewFinish {
  private settledTicks = 0;
  private blockedTicks = 0;
  private readonly approachingRivals = new Set<string>();

  private constructor(private readonly route: WorldRoute) {}

  static create(route: WorldRoute, developmentHandoff: boolean): HopePreviewFinish | null {
    if (!developmentHandoff || route.id !== 'nrn-bc-hope-offline-v1' || route.length !== HOPE_COLLISION_CAP_M || route.data.chapterFinish) return null;
    // Check the source knots without assigning release chapter metadata to the pilot.
    validateRoute({...route.data, chapterFinish: {kind: 'hope-water-avenue', scoringChainageM: line}});
    return new HopePreviewFinish(route);
  }

  resetDwell(): void { this.settledTicks = this.blockedTicks = 0; }

  beforeStep(state: CampaignState, vehicle: VehicleState, p: RouteProjection, grip: number, input: VehicleInput,
    actors: ReadonlyMap<string, VehicleState>): VehicleInput {
    this.approachingRivals.clear();
    for (const rival of state.rivals) {
      if (rival.progressM >= line - 3 && rival.progressM < line && rival.finishTimeS === null) this.approachingRivals.add(rival.id);
    }
    const demand = streamingDemand(vehicle, p, grip, 1);
    const a = demand.brakingDecelerationMps2;
    // Leave a second of reserve. Do not use a span clipped at the package cap.
    const envelope = Math.sqrt(a * a + 2 * a * Math.max(0, target - p.chainage)) - a;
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
    return routeFollowingControl(vehicle, this.route, {progressM: p.chainage, laneOffsetM: 1.55,
      targetSpeedMps: Math.min(12, envelope), endM: this.route.length, stopM: target, grip, obstacles}).input;
  }

  /** After shared physics, validated campaign progress, damage and checkpoint processing. */
  afterStep(state: CampaignState, vehicle: VehicleState, before: RouteProjection, after: RouteProjection,
    physicalRivalIds: ReadonlySet<string>): boolean {
    for (const rival of state.rivals) {
      if (rival.status !== 'racing' || rival.progressM < line) continue;
      if (rival.finishTimeS !== null) {
        // Continue past the line until the shared controller brakes near the end.
        if (rival.progressM > line + 20 && Math.abs(rival.speedMps) < .15) rival.status = 'finished';
        continue;
      }
      if (!this.approachingRivals.has(rival.id) || rival.checkpointM !== 150_000 || rival.speedMps <= 0) continue;
      if (physicalRivalIds.has(rival.id)) {
        const p = this.route.project(rival.vehicle.position.x, rival.vehicle.position.z, rival.progressM, 10);
        if (!onPavement(rival.vehicle, p) || Math.cos(rival.vehicle.heading - p.sample.heading) <= 0) continue;
      }
      rival.finishTimeS = state.elapsedS;
      addRivalHistory(rival, 'finish', 'Crossed the Hope preview line at Douglas Street.');
    }
    if (state.status === 'restart-required' || state.status === 'coverage-end') {
      state.finishTimeS = null;
      this.resetDwell();
      return false;
    }
    if (state.status === 'racing' && before.chainage < line && after.chainage >= line) {
      const forward = streamingDemand(vehicle, after, 1, 0).velocityMps;
      if (!onPavement(vehicle, after) || vehicle.speedMps <= 0 || forward <= 0 ||
          after.chainage - before.chainage > forward * VEHICLE_FIXED_DT * 1.75 + .05 ||
          Math.abs(state.progressM - after.chainage) > .1 ||
          (state.mode === 'campaign' && (!checkpoints(state) || state.validatedProgressM < line))) return interrupted(state);
      state.status = 'finale';
      state.story.objective = 'Hope • Slowing to a stop on Water Avenue.';
      if (state.mode === 'campaign') state.finishTimeS = state.elapsedS;
      this.resetDwell();
      return false;
    }
    if (state.status !== 'finale' || state.paused) {
      this.resetDwell();
      return false;
    }
    if (after.chainage < line || after.chainage > line + 72) return interrupted(state);
    if (!atRest(vehicle, after)) {
      this.settledTicks = 0;
      // A blocked lane, depleted car or zero speed limiter cannot leave the player
      // waiting forever under the automatic controller. Retain the actual recovery.
      this.blockedTicks = Math.abs(vehicle.speedMps) < .15 ? this.blockedTicks + 1 : 0;
      if (this.blockedTicks * VEHICLE_FIXED_DT >= 10) return interrupted(state);
      return false;
    }
    this.blockedTicks = 0;
    if (++this.settledTicks * VEHICLE_FIXED_DT < 1) return false;
    if (state.mode === 'campaign') {
      state.finishRank = getStandings(state).findIndex(row => row.id === 'player') + 1;
      state.status = 'finished';
    } else {
      state.status = 'coverage-end';
    }
    state.story.objective = 'Arrived in Hope.';
    return true;
  }

  validateRestore(state: CampaignState, vehicle: VehicleState): void {
    if (state.status !== 'finale' && state.status !== 'finished') {
      if (state.finishTimeS !== null || state.finishRank !== null || state.status === 'cinematic') {
        throw new Error('Unexpected finish data in the Hope preview.');
      }
      return;
    }
    const p = this.route.project(vehicle.position.x, vehicle.position.z, state.progressM, 100);
    const scored = state.mode === 'campaign';
    if (p.chainage < line || p.chainage > line + 72 || Math.abs(state.progressM - p.chainage) > .1 || !onPavement(vehicle, p) ||
        (scored ? !checkpoints(state) || state.finishTimeS === null || state.finishTimeS <= 0 || state.finishTimeS > state.elapsedS ||
          state.validatedProgressM < line : state.finishTimeS !== null) ||
        (state.status === 'finished' ? !scored || state.elapsedS - state.finishTimeS! < 1 - 1e-8 || !atRest(vehicle, p) ||
          state.finishRank !== getStandings(state).findIndex(row => row.id === 'player') + 1 : state.finishRank !== null)) {
      throw new Error('The saved Hope preview finish is inconsistent. Restore a recovery checkpoint.');
    }
  }

  result(state: CampaignState, vehicle?: ResultVehicle): string | undefined {
    if (state.status === 'finished' && state.finishRank && state.finishTimeS !== null) {
      // G14.06: rank, time, distance, peak speed, energy, damage and retries from the campaign ledger.
      return `Hope preview complete at Douglas Street, km ${(line / 1000).toFixed(3)} • ${formatRaceResult(summariseRace(state, vehicle))}.`;
    }
    if (state.status === 'coverage-end' && state.mode === 'free-drive' && state.progressM >= line + 20 && state.progressM <= line + 72) {
      return 'You reached Hope and stopped safely on Water Avenue. Free drive has no race result.';
    }
  }
}
