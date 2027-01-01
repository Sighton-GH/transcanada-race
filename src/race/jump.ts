/**
 * Freeplay's jump to another place on the map: the drive as it goes on from there. Nothing drives through the road between.
 * The result is an ordinary save that stands at the new place, which the game opens as it opens any other
 * (src/app/game.ts), so the road there is loaded and checked before the car stands on it.
 *
 * What goes along: the car with its paint, tuning, damage and wear, the money, the weather, the look and the clock.
 * What does not: the traffic and police of the place left behind, and a chase that was on. The tank is full on arrival.
 * With rivals the whole field lines up there for a new standing start, and the clock starts again with it.
 */
import { createTraffic } from '../ai/traffic';
import { createPursuit } from '../ai/pursuit';
import { createRivals, FIELD_PACE_SCALE } from '../ai/rivals';
import { GRID_ROW_M, GRID_SIZE, gridPose, lineUpField, startGridSlots, type GridRoute } from '../ai/start-grid';
import { createVehicleState, getVehicleDefinition, WHEEL_IDS } from '../vehicles';
import type { VehicleState } from '../vehicles';
import { INTERVAL_CHECKPOINT_M } from './checkpoints';
import { skyUtcMs } from './drive-look';
import { mayJump } from './game-mode';
import { createStory, enterChapter } from './story';
import type { CampaignState, RouteMetadata } from './types';

/** Room left before the finish line, so that arriving is still something to drive to. */
export const JUMP_FINISH_ROOM_M = 2000;
/** The farthest a landing moves to keep clear of roadworks and crash scenes; they reach over less than a kilometre. */
const SEARCH_M = 2000, SEARCH_STEP_M = 25;

/** The chainage nearest to the one picked where the car, and with rivals the whole grid, can stand. `blocked`: roadworks and crash scenes. */
export function landingM(wantedM: number, finishM: number, rivals = false, blocked: (progressM: number) => boolean = () => false): number {
  if (!Number.isFinite(wantedM)) throw new Error('Choose a place on the road');
  const last = Math.max(0, finishM - JUMP_FINISH_ROOM_M), at = Math.max(0, Math.min(last, wantedM)), gridM = rivals ? GRID_SIZE * GRID_ROW_M : 0;
  const clear = (m: number) => { for (let d = 0; d < gridM; d += 50) if (blocked(m + d)) return false; return !blocked(m + gridM); };
  // Ahead of the picked place first: a jump never lands short of the town the player chose when the road beyond it is free.
  for (let off = 0; off <= SEARCH_M; off += SEARCH_STEP_M) for (const m of off ? [at + off, at - off] : [at]) if (m >= 0 && m <= last && clear(m)) return m;
  return at;
}

/** The same car, standing in the slow lane at `progressM` with a full tank and a cool engine. */
export function carAt(vehicle: Readonly<VehicleState>, route: GridRoute, progressM: number): VehicleState {
  const def = getVehicleDefinition(vehicle.definitionId), slot = startGridSlots(route, progressM, 1)[0]!, pose = gridPose(route, slot, def.id);
  const next: VehicleState = { ...createVehicleState(def, pose.position), heading: pose.heading, rotation: pose.rotation };
  for (const key of ['fuelUsedL', 'energyUsedKwh', 'energyRegeneratedKwh', 'distanceM', 'peakSpeedMps', 'elapsedS', 'limiterEnabled', 'limiterTargetMps', 'cruiseTargetMps'] as const) (next as unknown as Record<string, unknown>)[key] = vehicle[key];
  next.damage = structuredClone(vehicle.damage); next.assists = { ...vehicle.assists }; next.tuning = { ...vehicle.tuning }; next.cosmetics = { ...vehicle.cosmetics };
  if (vehicle.wear) next.wear = { ...vehicle.wear }; else delete next.wear;
  for (const id of WHEEL_IDS) next.wheels[id].wear = vehicle.wheels[id].wear;
  return next;
}

/** The drive and its car as they stand at `progressM` (from `landingM`). Neither of the two given is changed. */
export function jumpTo(from: Readonly<CampaignState>, car: Readonly<VehicleState>, route: GridRoute, progressM: number, chapters: RouteMetadata['chapters'] = []): { campaign: CampaignState; vehicle: VehicleState } {
  if (!mayJump(from)) throw new Error('Only a Freeplay drive can go on from another place');
  if (car.destroyed) throw new Error('A totalled car cannot go on');
  const { worldActors: _left, start: _start, ...kept } = from;
  const campaign: CampaignState = structuredClone(kept);
  delete campaign.checkpointHold;
  campaign.status = 'racing'; campaign.finishTimeS = campaign.finishRank = null; campaign.jumps = (from.jumps ?? 0) + 1;
  campaign.progressM = campaign.validatedProgressM = campaign.checkpointM = progressM; campaign.checkpointEvents = [];
  // The next mark is worked out from the road at the first step (stepCampaign); until then none may lie behind the car.
  campaign.nextCheckpointM = (Math.floor(progressM / INTERVAL_CHECKPOINT_M) + 1) * INTERVAL_CHECKPOINT_M;
  campaign.traffic = createTraffic(from.seed + campaign.jumps, { density: from.traffic.density, maxAgents: from.traffic.maxAgents });
  campaign.pursuit = createPursuit(from.pursuit.difficulty);
  // Chapters on the way there are behind the car, not reached by it: they pay nothing.
  for (const chapter of chapters) if (chapter.startM <= progressM) enterChapter(campaign.story, chapter.id);
  campaign.story.visible = false; campaign.story.presentation = { beatIndex: 0, beatElapsedS: 0, completed: true }; campaign.story.objective = createStory(false).objective;
  if (from.rivals.length) {
    // A new standing start: its clock runs from GO, and the sky, the date and the weather go on from where they were.
    const skyMs = skyUtcMs(from);
    if (campaign.timeOfDay) campaign.timeOfDay = { ...campaign.timeOfDay, utcMs: skyMs, atS: 0 };
    campaign.weather.nextChangeS -= from.elapsedS; campaign.startUtcMs = campaign.worldUtcMs = from.worldUtcMs; campaign.elapsedS = 0;
    campaign.director.nextEventS = Math.max(0, campaign.director.nextEventS - from.elapsedS);
    campaign.rivals = createRivals(from.rivals.map(rival => rival.carId), FIELD_PACE_SCALE[from.pursuit.difficulty]);
    lineUpField(campaign, route, progressM);
    for (const rival of campaign.rivals) rival.checkpointM = Math.floor(rival.progressM / INTERVAL_CHECKPOINT_M) * INTERVAL_CHECKPOINT_M;
  } else { campaign.traffic.elapsedS = campaign.traffic.nextSpawnS = from.elapsedS; }
  return { campaign, vehicle: carAt(car, route, progressM) };
}
