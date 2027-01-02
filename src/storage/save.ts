import { validateVehicleState } from '../vehicles/state';
import { validSourceRevision,validGeometrySupportHash } from '../world/source-revision';
import type { CampaignState } from '../race/types';
import { CHAPTERS } from '../race/story';
import { validateWorldActors } from '../ai/world-actors';
import { validateWallet } from '../race/wallet';
import { raceStarted, validRaceStart } from '../race/race-start';
import { validScenePlan } from '../world/road-scenes';
import { validSurroundings, type Surroundings } from '../race/surroundings';
export const SAVE_SCHEMA_VERSION = 1 as const;
/** Geometry of the current sampled road: writers and diagnostic seed saves must agree. */
const ROAD_GEOMETRY_VERSIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const;
export type RoadGeometryVersion = typeof ROAD_GEOMETRY_VERSIONS[number];
export const ROAD_GEOMETRY_VERSION = ROAD_GEOMETRY_VERSIONS.at(-1)!;
export function validRoadGeometryVersion(value: unknown): value is RoadGeometryVersion | undefined {
  return value === undefined || ROAD_GEOMETRY_VERSIONS.some(v => v === value);
}
export const MAX_SAVE_BYTES = 4 * 1024 * 1024;
export interface GameSnapshot<TVehicle = unknown> {
  canyonVersion?: RoadGeometryVersion;
  /** Exact clean revision that wrote these poses, when available. */
  sourceRevision?: string;
  /** Exact local Tank Hill geometry/support receipt, independent of a clean source build. */
  tankHillSupportSha256?:string;
  schemaVersion: 1;
  releaseId: string;
  datasetId: string;
  routeHash: string;
  campaign: CampaignState;
  vehicle: TVehicle;
  globalPosition: { lat: number; lon: number; height: number };
  settingsRef: string;
  /** v1 extension: legacy saves remain readable; recovery is separate from manual progress. */
  recovery?: Omit<GameSnapshot<TVehicle>, 'recovery'>;
  runtime?: { performanceMode: boolean; camera: 'chase' | 'cockpit' };
}
export interface SaveEnvelope<TVehicle = unknown> {
  format: 'transcanada-race-save';
  version: 1;
  checksum: string;
  snapshot: GameSnapshot<TVehicle>;
}
export interface SaveCompatibility { datasetId?: string; routeHash?: string; releaseId?: string }
export class SaveError extends Error {
  constructor(public readonly code: 'invalid' | 'version' | 'checksum' | 'world' | 'unavailable' | 'quota' | 'conflict', message: string) { super(message); this.name = 'SaveError'; }
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function requireString(value: unknown, name: string, max = 2048): asserts value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) throw new SaveError('invalid', `Invalid ${name}`);
}
function requireNumber(value: unknown, name: string, min = -Infinity, max = Infinity): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new SaveError('invalid', `Invalid ${name}`);
}
/** Reject values JSON.stringify would silently discard/coerce and hostile object shapes. */
export function assertJsonValue(value: unknown, depth = 0, budget = { nodes: 0 }): void {
  if (++budget.nodes > 100_000 || depth > 48) throw new SaveError('invalid', 'Save structure exceeds supported limits');
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number') { requireNumber(value, 'numeric data'); return; }
  if (typeof value === 'string') { if (value.length > 100_000) throw new SaveError('invalid', 'Save string exceeds supported limits'); return; }
  if (Array.isArray(value)) {
    if (value.length > 10_000) throw new SaveError('invalid', 'Save array exceeds supported limits');
    for (const item of value) assertJsonValue(item, depth + 1, budget);
    return;
  }
  if (!isRecord(value) || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) throw new SaveError('invalid', 'Save contains unsupported values');
  const keys = Object.keys(value);
  if (keys.length > 1000) throw new SaveError('invalid', 'Save object exceeds supported limits');
  for (const key of keys) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new SaveError('invalid', 'Save contains a forbidden object key');
    assertJsonValue(value[key], depth + 1, budget);
  }
}
function requireNullableNumber(value: unknown, name: string, minimum = 0): void {
  if (value !== null) requireNumber(value, name, minimum);
}
function validateHistoryItem(value: unknown): void {
  if (!isRecord(value)) throw new SaveError('invalid', 'Invalid rival history item');
  requireString(value.kind, 'history kind'); requireString(value.detail, 'history detail');
  requireNumber(value.elapsedS, 'history time', 0); requireNumber(value.progressM, 'history progress', 0);
}
function validateDirectorEvent(value: unknown): void {
  if (!isRecord(value)) throw new SaveError('invalid', 'Invalid director event');
  for (const key of ['id', 'title', 'description']) requireString(value[key], `event ${key}`);
  if (!['clean-sector', 'reserve-run', 'rival-duel', 'rhythm', 'weather-window'].includes(value.type as string)) throw new SaveError('invalid', 'Invalid event type');
  for (const key of ['startS', 'startM', 'deadlineS', 'targetM', 'incidentCountAtStart']) requireNumber(value[key], `event ${key}`, 0);
  if ((value.deadlineS as number) < (value.startS as number) || (value.targetM as number) < (value.startM as number) || typeof value.completed !== 'boolean' || typeof value.failed !== 'boolean' || (value.completed && value.failed)) throw new SaveError('invalid', 'Inconsistent event state');
  if (value.targetRivalId !== null) requireString(value.targetRivalId, 'event rival');
  for (const key of ['templateId', 'region', 'chapterId']) if (value[key] !== undefined) requireString(value[key], `event ${key}`, 200);
  if (value.chapterId !== undefined && !CHAPTERS.some(chapter => chapter.id === value.chapterId)) throw new SaveError('invalid', 'Invalid event chapter');
  for (const key of ['lastSampleS', 'lastPlayerM', 'lastRivalM']) if (value[key] !== undefined) requireNumber(value[key], `event ${key}`, 0);
  if (value.lastSampleS !== undefined && (value.lastSampleS as number) < (value.startS as number)) throw new SaveError('invalid', 'Invalid event sample time');
  if (value.outcomeReason !== undefined && !['completed', 'deadline', 'collision', 'vehicle-unavailable', 'rival-unavailable', 'rival-finished-first', 'resource-target', 'condition-target', 'interrupted'].includes(value.outcomeReason as string)) throw new SaveError('invalid', 'Invalid event outcome');
  if ((value.completed && value.outcomeReason !== undefined && value.outcomeReason !== 'completed') || (value.failed && value.outcomeReason === 'completed')) throw new SaveError('invalid', 'Inconsistent event outcome');
}
function validateCampaign(value: unknown): asserts value is CampaignState {
  if (!isRecord(value) || value.schemaVersion !== 1) throw new SaveError('version', 'Unsupported campaign schema');
  for (const key of ['runId', 'carId', 'season', 'status']) requireString(value[key], key);
  if (!['campaign', 'free-drive'].includes(value.mode as string)) throw new SaveError('invalid', 'Invalid game mode');
  // Police in Freeplay; optional so free drives from before it load without them.
  if (value.police !== undefined && (value.police !== true || value.mode !== 'free-drive')) throw new SaveError('invalid', 'Invalid police choice');
  if (value.jumps !== undefined && (!Number.isSafeInteger(value.jumps) || (value.jumps as number) < 1 || value.mode !== 'free-drive')) throw new SaveError('invalid', 'Invalid jump count');
  if (!['spring', 'summer', 'autumn', 'winter'].includes(value.season as string)) throw new SaveError('invalid', 'Invalid season');
  // Christmas scenery; optional so saves from before it load (they look like their season).
  if (value.scenery !== undefined && (value.scenery !== 'christmas' || value.season !== 'winter')) throw new SaveError('invalid', 'Invalid scenery');
  // The look picked during a drive; optional for the same reason, and never tied to the season.
  // Weather by region; optional so drives from before it load and keep their own.
  if (value.weatherModel !== undefined && value.weatherModel !== 'regional') throw new SaveError('invalid', 'Invalid weather model');
  if (value.sceneryNow !== undefined && !['season', 'christmas'].includes(value.sceneryNow as string)) throw new SaveError('invalid', 'Invalid scenery');
  if (value.seasonNow !== undefined && !['spring', 'summer', 'autumn', 'winter'].includes(value.seasonNow as string)) throw new SaveError('invalid', 'Invalid season');
  if (value.timeOfDay !== undefined) {
    if (!isRecord(value.timeOfDay) || !['cycle', 'day', 'night'].includes(value.timeOfDay.mode as string)) throw new SaveError('invalid', 'Invalid time of day');
    requireNumber(value.timeOfDay.utcMs, 'time of day', -8.64e15, 8.64e15); requireNumber(value.timeOfDay.atS, 'time of day', 0);
  }
  // Roadworks and crash scenes; optional so saves from before them load.
  if (value.roadScenes !== undefined && !validScenePlan(value.roadScenes)) throw new SaveError('invalid', 'Invalid road scenes');
  // A malformed damage snapshot must not be accepted and silently discarded on restore.
  if (value.surroundings !== undefined && !validSurroundings(value.surroundings as Surroundings)) throw new SaveError('invalid', 'Invalid saved surroundings');
  if (!['racing', 'coverage-end', 'restart-required', 'finale', 'cinematic', 'finished'].includes(value.status as string)) throw new SaveError('invalid', 'Invalid campaign status');
  requireNullableNumber(value.finishTimeS, 'finish time'); requireNullableNumber(value.finishRank, 'finish rank', 1);
  if (value.finishRank !== null && (!Number.isInteger(value.finishRank) || (value.finishRank as number) > 16)) throw new SaveError('invalid', 'Invalid finish rank');
  for (const key of ['datasetId', 'routeHash']) if (value[key] !== null) requireString(value[key], key);
  if (typeof value.paused !== 'boolean') throw new SaveError('invalid', 'Invalid pause state');
  if (value.checkpointHold !== undefined && typeof value.checkpointHold !== 'boolean') throw new SaveError('invalid', 'Invalid checkpoint hold');
  for (const key of ['seed', 'elapsedS', 'progressM', 'validatedProgressM', 'checkpointM', 'nextCheckpointM', 'cinematicS']) requireNumber(value[key], key, 0);
  requireNumber(value.startUtcMs, 'start time', -8.64e15, 8.64e15);
  requireNumber(value.worldUtcMs, 'world time', -8.64e15, 8.64e15);
  if (Math.abs(value.worldUtcMs - (value.startUtcMs + (value.elapsedS as number) * 1000)) > 1) throw new SaveError('invalid', 'Campaign clock is inconsistent');
  if (!Array.isArray(value.rivals) || !(value.rivals.length === 15 || (value.rivals.length === 0 && value.mode === 'free-drive'))) throw new SaveError('invalid', 'Save must contain the complete rival roster');
  const ids = new Set<string>();
  for (const rival of value.rivals) {
    if (!isRecord(rival)) throw new SaveError('invalid', 'Invalid rival');
    for (const key of ['id', 'name', 'carId', 'bio', 'colour']) requireString(rival[key], `rival ${key}`);
    const id = rival.id as string;
    if (ids.has(id)) throw new SaveError('invalid', 'Duplicate rival identity'); ids.add(id);
    for (const key of ['progressM', 'elapsedS', 'checkpointM', 'energyUsed', 'releaseS', 'serviceRemainingS', 'maxSpeedMps', 'accelerationMps2', 'consumptionPerMetre']) requireNumber(rival[key], `rival ${key}`, 0);
    // A rival shunted backwards rolls in reverse, so its speed is signed like its vehicle's.
    requireNumber(rival.speedMps, 'rival speedMps', -300, 300);
    for (const key of ['energy', 'damage']) requireNumber(rival[key], `rival ${key}`, 0, 1);
    requireNumber(rival.nitro, 'rival nitro', 0, 100);
    if (!['queued', 'racing', 'servicing', 'finished', 'failed'].includes(rival.status as string)) throw new SaveError('invalid', 'Invalid rival state');
    if (!isRecord(rival.traits)) throw new SaveError('invalid', 'Rival traits missing');
    for (const key of ['pace', 'caution', 'efficiency', 'consistency']) requireNumber(rival.traits[key], `rival ${key}`, 0, 1);
    requireNumber(rival.lane, 'rival lane', 0, 8);
    requireNullableNumber(rival.nextServiceM, 'rival service position'); requireNullableNumber(rival.finishTimeS, 'rival finish time');
    if (!validateVehicleState(rival.vehicle) || rival.vehicle.definitionId !== rival.carId) throw new SaveError('invalid', 'Invalid rival vehicle physics state');
    if (!Array.isArray(rival.history) || rival.history.length > 64) throw new SaveError('invalid', 'Invalid rival history');
    rival.history.forEach(validateHistoryItem);
  }
  if (value.worldActors !== undefined) {
    try { validateWorldActors(value.worldActors); } catch (error) { throw new SaveError('invalid', error instanceof Error ? error.message : 'Invalid world actors'); }
    if (value.worldActors.ground.some(actor => ids.has(actor.id) || actor.id === 'player')) throw new SaveError('invalid', 'World actor conflicts with a race identity');
  }
  // Round 6 money; optional so saves from before it load (they start at $0).
  if (value.wallet !== undefined && !validateWallet(value.wallet)) throw new SaveError('invalid', 'Invalid race money');
  // Standing start; optional so saves from before it load (they have already started).
  if (value.start !== undefined && (!validRaceStart(value.start) || !value.rivals.length || (!raceStarted({ start: value.start }) && (value.elapsedS as number) !== 0))) throw new SaveError('invalid', 'Invalid race start state');
  if (isRecord(value.stats) && value.stats.energyUnit !== undefined && value.stats.energyUnit !== 'MJ') throw new SaveError('invalid', 'Invalid energy ledger unit');
  if (!isRecord(value.traffic) || value.traffic.schemaVersion !== 1 || !Array.isArray(value.traffic.agents) || !Array.isArray(value.traffic.history)) throw new SaveError('invalid', 'Traffic persistence is missing');
  requireNumber(value.traffic.maxAgents, 'traffic budget', 1, 96);
  requireNumber(value.traffic.density, 'traffic density', 0, 1);
  for (const key of ['rng', 'elapsedS', 'nextSpawnS', 'serial', 'retired', 'rejectedSpawns']) requireNumber(value.traffic[key], `traffic ${key}`, 0);
  if (value.traffic.agents.length > value.traffic.maxAgents || value.traffic.history.length > 64) throw new SaveError('invalid', 'Traffic persistence exceeds its budget');
  const trafficIds = new Set<string>();
  for (const agent of value.traffic.agents) {
    if (!isRecord(agent)) throw new SaveError('invalid', 'Invalid traffic agent');
    requireString(agent.id, 'traffic identity');
    if (trafficIds.has(agent.id)) throw new SaveError('invalid', 'Duplicate traffic identity');
    trafficIds.add(agent.id);
    if (![1, -1].includes(agent.direction as number)) throw new SaveError('invalid', 'Invalid traffic direction');
    for (const key of ['progressM', 'speedMps', 'fuelL', 'fuelUsedL', 'distanceM', 'lengthM', 'widthM', 'heightM', 'massKg', 'desiredSpeedMps', 'maxAccelerationMps2', 'comfortableBrakeMps2', 'stoppedS']) requireNumber(agent[key], `traffic ${key}`, 0);
    requireNumber(agent.damage, 'traffic damage', 0, 1); requireNumber(agent.accelerationMps2, 'traffic acceleration');
    requireNumber(agent.lane, 'traffic lane');
    if (!['sedan', 'estate', 'van', 'truck','bike','semi','logs','btrain','boat','trailer','plough'].includes(agent.kind as string) || !['none', 'left', 'right'].includes(agent.indicator as string) || typeof agent.brakeLights !== 'boolean' || !Array.isArray(agent.history) || agent.history.length > 8) throw new SaveError('invalid', 'Invalid civilian state');
  }
  if (!isRecord(value.pursuit) || !['relaxed', 'balanced', 'relentless'].includes(value.pursuit.difficulty as string)) throw new SaveError('invalid', 'Invalid pursuit difficulty');
  if (!['calm', 'noticed', 'active', 'escalated', 'intense', 'cooldown', 'caught'].includes(value.pursuit.stage as string)) throw new SaveError('invalid', 'Invalid pursuit state');
  requireNumber(value.pursuit.heat, 'pursuit heat', 0, 100);
  for (const key of ['quietS', 'captureS', 'lastIncidentS', 'incidents']) requireNumber(value.pursuit[key], key, 0);
  if (value.pursuit.activeUnits !== undefined) requireNumber(value.pursuit.activeUnits, 'active units', 0, 102);
  requireNumber(value.pursuit.requestedGroundUnits, 'ground units', 0, Number.MAX_SAFE_INTEGER);
  if (typeof value.pursuit.helicopterRequested !== 'boolean') throw new SaveError('invalid', 'Invalid helicopter state');
  if (value.pursuit.wanted !== undefined) {
    const wanted = value.pursuit.wanted;
    if (!isRecord(wanted)) throw new SaveError('invalid', 'Invalid wanted level');
    for (const key of ['offences', 'total', 'serial', 'collisionCooldownS', 'fadeS', 'unseenS']) requireNumber(wanted[key], `wanted ${key}`, 0);
    if (wanted.crashM !== undefined) requireNumber(wanted.crashM, 'collision location', 0);
    // Ongoing-offence timers run negative while they wait for a repeat (at most a minute).
    if (wanted.speedingCount !== undefined) requireNumber(wanted.speedingCount, 'wanted speedingCount', 0, 3);
    for (const key of ['speedingS', 'wrongWayS', 'evadingS']) requireNumber(wanted[key], `wanted ${key}`, -60, 60);
    if (wanted.graceS !== undefined) requireNumber(wanted.graceS, 'wanted grace', 0, 60);
    if ((wanted.offences as number) > (wanted.total as number) || !Number.isInteger(wanted.offences) || !Number.isInteger(wanted.total) || !Number.isInteger(wanted.serial)) throw new SaveError('invalid', 'Invalid wanted level');
    if (typeof wanted.spotted !== 'boolean' || !(wanted.lastEvent === null || ['ramming', 'hit-run', 'cut-off', 'dangerous-pass', 'closed-lane', 'tailgating', 'speeding', 'wrong-way', 'collision', 'ramming-police', 'evading', 'withdrew', 'chase', 'escaped', 'cleared'].includes(wanted.lastEvent as string))) throw new SaveError('invalid', 'Invalid wanted level');
  }
  if (!isRecord(value.weather) || !isRecord(value.director) || !isRecord(value.story) || !isRecord(value.stats)) throw new SaveError('invalid', 'Campaign subsystem state is missing');
  for (const key of ['kind', 'target']) if (!['clear', 'rain', 'fog', 'snow'].includes(value.weather[key] as string)) throw new SaveError('invalid', 'Invalid weather state');
  for (const key of ['intensity', 'wetness', 'fog']) requireNumber(value.weather[key], key, 0, 1);
  for (const key of ['temperatureC', 'windMps', 'nextChangeS', 'rng']) requireNumber(value.weather[key], key);
  for (const key of ['distanceM', 'peakSpeedMps', 'energyUsed', 'collisions', 'retries', 'objectivesCompleted']) requireNumber(value.stats[key], `stat ${key}`, 0);
  if (!Array.isArray(value.checkpointEvents) || value.checkpointEvents.length > 64) throw new SaveError('invalid', 'Invalid checkpoint events');
  for (const checkpoint of value.checkpointEvents) {
    if (!isRecord(checkpoint) || !['interval', 'chapter', 'place', 'finale'].includes(checkpoint.kind as string)) throw new SaveError('invalid', 'Invalid checkpoint event');
    requireString(checkpoint.id, 'checkpoint identity'); requireNumber(checkpoint.progressM, 'checkpoint progress', 0); requireNumber(checkpoint.elapsedS, 'checkpoint time', 0);
  }
  if (!Array.isArray(value.director.history) || value.director.history.length > 64 || !Array.isArray(value.director.lastTypes) || value.director.lastTypes.length > 3) throw new SaveError('invalid', 'Invalid event history');
  for (const key of ['rng', 'nextEventS', 'serial']) requireNumber(value.director[key], `director ${key}`, 0);
  if (value.director.active !== null) validateDirectorEvent(value.director.active);
  value.director.history.forEach(validateDirectorEvent);
  for (const type of value.director.lastTypes) requireString(type, 'recent event type');
  if (!Array.isArray(value.story.visited) || value.story.visited.length > 12 || typeof value.story.visible !== 'boolean') throw new SaveError('invalid', 'Invalid story state');
  if (value.director.nextEventM !== undefined) requireNumber(value.director.nextEventM, 'event progress cooldown', 0);
  if (value.director.lastTemplateIds !== undefined) {
    if (!Array.isArray(value.director.lastTemplateIds) || value.director.lastTemplateIds.length > 8) throw new SaveError('invalid', 'Invalid recent event templates');
    for (const id of value.director.lastTemplateIds) requireString(id, 'recent event template', 200);
  }
  for (const chapter of value.story.visited) if (!CHAPTERS.some(definition => definition.id === chapter)) throw new SaveError('invalid', 'Unknown visited chapter');
  if (new Set(value.story.visited).size !== value.story.visited.length || !value.story.visited.includes(value.story.chapterId)) throw new SaveError('invalid', 'Inconsistent visited chapters');
  for (const key of ['chapterId', 'currentText', 'speaker', 'objective']) requireString(value.story[key], `story ${key}`, 10_000);
  const storyChapterId = value.story.chapterId;
  const chapter = CHAPTERS.find(definition => definition.id === storyChapterId);
  if (!chapter) throw new SaveError('invalid', 'Unknown current chapter');
  if (value.story.presentation !== undefined) {
    const presentation = value.story.presentation;
    if (!isRecord(presentation) || !Number.isInteger(presentation.beatIndex) || typeof presentation.completed !== 'boolean') throw new SaveError('invalid', 'Invalid story presentation');
    requireNumber(presentation.beatIndex, 'story beat index', 0, chapter.beats.length - 1);
    requireNumber(presentation.beatElapsedS, 'story beat time', 0, chapter.beats[presentation.beatIndex]!.durationS);
    if (presentation.completed && value.story.visible) throw new SaveError('invalid', 'Completed story presentation cannot remain visible');
  }
}
export function validateSnapshot(value: unknown, compatibility: SaveCompatibility = {}): asserts value is GameSnapshot {
  assertJsonValue(value);
  if (!isRecord(value) || value.schemaVersion !== SAVE_SCHEMA_VERSION) throw new SaveError('version', 'This save uses an unsupported version; it has not been overwritten');
  if (!validRoadGeometryVersion(value.canyonVersion)) throw new SaveError('version', 'Unsupported road geometry version; the existing save was preserved');
  if (!validSourceRevision(value.sourceRevision)) throw new SaveError('invalid', 'Invalid source revision');
  if(!validGeometrySupportHash(value.tankHillSupportSha256))throw new SaveError('invalid','Invalid Tank Hill support receipt');
  for (const key of ['releaseId', 'datasetId', 'routeHash', 'settingsRef']) requireString(value[key], key);
  validateCampaign(value.campaign);
  if (value.campaign.datasetId !== null && value.campaign.datasetId !== value.datasetId) throw new SaveError('world', 'Campaign and save world identifiers disagree');
  if (value.campaign.routeHash !== null && value.campaign.routeHash !== value.routeHash) throw new SaveError('world', 'Campaign and save route hashes disagree');
  if (!validateVehicleState(value.vehicle)) throw new SaveError('invalid', 'Vehicle state is missing or invalid');
  if (value.vehicle.definitionId !== value.campaign.carId) throw new SaveError('invalid', 'Player car identity does not match its vehicle state');
  if (!isRecord(value.globalPosition)) throw new SaveError('invalid', 'Global position is missing');
  requireNumber(value.globalPosition.lat, 'latitude', -90, 90);
  requireNumber(value.globalPosition.lon, 'longitude', -180, 180);
  requireNumber(value.globalPosition.height, 'height', -1000, 20_000);
  for (const key of ['datasetId', 'routeHash', 'releaseId'] as const) if (compatibility[key] !== undefined && compatibility[key] !== value[key]) throw new SaveError('world', `Save ${key} does not match this build`);
  if (value.runtime !== undefined && (!isRecord(value.runtime) || typeof value.runtime.performanceMode !== 'boolean' || !['chase', 'cockpit'].includes(value.runtime.camera as string))) throw new SaveError('invalid', 'Invalid runtime preferences');
  if (value.recovery !== undefined) {
    if (!isRecord(value.recovery) || 'recovery' in value.recovery) throw new SaveError('invalid', 'Recovery snapshots cannot be nested');
    validateSnapshot(value.recovery, { datasetId: value.datasetId as string, routeHash: value.routeHash as string });
    if (value.recovery.campaign.runId !== value.campaign.runId || value.recovery.campaign.elapsedS > value.campaign.elapsedS + .001 || ['restart-required', 'coverage-end', 'finished', 'cinematic'].includes(value.recovery.campaign.status) || (value.recovery.vehicle as { destroyed: boolean }).destroyed) throw new SaveError('invalid', 'Recovery snapshot does not describe a safe checkpoint from this run');
  }

}
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
}
async function sha256(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new SaveError('unavailable', 'Secure browser storage integrity is unavailable; use a secure origin');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}
export async function encodeSave<TVehicle>(snapshot: GameSnapshot<TVehicle>): Promise<string> {
  // Snapshot before awaiting so live gameplay cannot mutate the payload during hashing.
  validateSnapshot(snapshot);
  const detached = structuredClone(snapshot);
  const body = canonical(detached);
  if (new TextEncoder().encode(body).byteLength > MAX_SAVE_BYTES) throw new SaveError('quota', 'Save exceeds the supported size limit');
  const envelope: SaveEnvelope<TVehicle> = { format: 'transcanada-race-save', version: 1, checksum: await sha256(body), snapshot: detached };
  return JSON.stringify(envelope);
}
export async function decodeSave<TVehicle = unknown>(text: string, compatibility: SaveCompatibility = {}): Promise<GameSnapshot<TVehicle>> {
  if (typeof text !== 'string' || new TextEncoder().encode(text).byteLength > MAX_SAVE_BYTES + 1024) throw new SaveError('invalid', 'Save file is too large');
  let envelope: unknown;
  try { envelope = JSON.parse(text); } catch { throw new SaveError('invalid', 'The save file is not valid JSON'); }
  if (!isRecord(envelope)) throw new SaveError('invalid', 'This is not a TransCanada Race save');
  // Give the snapshot exactly the same depth/node budget as encodeSave.
  // Validate the small envelope separately, with the same forbidden-key checks.
  const { snapshot, ...metadata } = envelope;
  assertJsonValue(metadata);
  if (envelope.format !== 'transcanada-race-save') throw new SaveError('invalid', 'This is not a TransCanada Race save');
  if (envelope.version !== 1) throw new SaveError('version', 'This save version is not supported; the existing save was preserved');
  if (typeof envelope.checksum !== 'string' || !/^[a-f0-9]{64}$/.test(envelope.checksum)) throw new SaveError('checksum', 'The save checksum is missing or invalid');
  validateSnapshot(snapshot, compatibility);
  if (await sha256(canonical(snapshot)) !== envelope.checksum) throw new SaveError('checksum', 'The save integrity check failed; no data has been loaded');
  return structuredClone(snapshot) as GameSnapshot<TVehicle>;
}
