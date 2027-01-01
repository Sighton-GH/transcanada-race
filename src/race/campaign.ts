import { createTraffic, DEFAULT_TRAFFIC_LANES, fillRoad, stepTraffic, type TrafficEnvironment } from '../ai/traffic';
import { CLOSURE_DRIVING } from '../ai/lane-closures';
import { createRivals, FIELD_PACE_SCALE, stepRivals } from '../ai/rivals';
import { createPursuit, createWanted, stepPursuit } from '../ai/pursuit';
import { createDirector, stepDirector } from './director';
import { assertFinite, assertStep, clamp } from './random';
import { createStory, enterChapter, chapterById, stepStory, dismissStory } from './story';
import { setTimeOfDay } from './drive-look';
import { hasPolice } from './game-mode';
import { createWeather, stepWeather, weatherGrip } from './weather';
import { climateAt, stepRegionalWeather } from './regional-weather';
import { canBoardCalgaryFlight, hasCalgaryRouteCoverage } from './calgary-boarding';
import { awardCheckpoint, awardFinish, createWallet, stepWallet, type WalletState } from './wallet';
import { advanceRaceStart, raceStarted } from './race-start';
import { offsetMinutesAt, timeZoneAt } from '../world/time-zones';
import type { CampaignOptions, CampaignState, CheckpointEvent, PlayerTelemetry, RouteMetadata, Season } from './types';
export * from './types';
export * from './race-start';
export { CHAPTERS } from './story';
export { PURSUIT_PRESETS } from '../ai/pursuit';

const CALGARY_BOARDING_SETTLE_S = .5;
import { INTERVAL_CHECKPOINT_M } from './checkpoints';
export { INTERVAL_CHECKPOINT_M } from './checkpoints';
/** Refused progress of the current run: where the projection was last step and how long it has moved like a car on the road. */
const refusedProgress = new WeakMap<CampaignState, { candidateM: number; steadyS: number }>();
/** A refused position is taken over after moving steadily this long, if it is no farther than this from the kept one. */
const PROGRESS_RESYNC_S = .5, PROGRESS_RESYNC_MAX_M = 60;
// A reload or restored checkpoint must qualify again from live physics.
const calgarySettledS = new WeakMap<CampaignState, number>();

/**
 * The weather a drive begins with. A drive whose weather follows the place starts at that place's own temperature, so
 * that the first minutes do not report the flat number of the older model; everything else - the kind, how wet the road
 * is, the fog, the seed's numbers and the time of the next change - is the same as before, so a drive saved before the
 * regional model still goes on exactly as it was.
 */
function regionalWeather(seed: number, season: Season, initialWeather: CampaignOptions['initialWeather'], model: CampaignOptions['weatherModel']) {
  const weather = createWeather(seed, season, initialWeather);
  if (model === 'regional') weather.temperatureC = climateAt(0, season).temperatureC;
  return weather;
}

export function createCampaign(options: CampaignOptions): CampaignState {
  if (!options.carId) throw new Error('Choose a vehicle before starting a campaign');
  const seed = (options.seed ?? 0xaca2026) >>> 0;
  const startUtcMs = options.startUtcMs ?? Date.UTC(2026, 5, 21, 14, 30);
  assertFinite(startUtcMs, 'startUtcMs');
  const season = options.scenery === 'christmas' ? 'winter' : options.season ?? 'summer';
  // Rain would fall on lying snow: at Christmas it falls as snow.
  const initialWeather = options.scenery === 'christmas' && options.initialWeather === 'rain' ? 'snow' : options.initialWeather;
  const mode = options.mode ?? 'campaign';
  const drive: CampaignState = {
    schemaVersion: 1, runId: `run-${seed.toString(16)}-${startUtcMs}-${options.carId}`,
    carId: options.carId, mode, seed, season, startUtcMs, elapsedS: 0, worldUtcMs: startUtcMs,
    paused: false, status: 'racing', progressM: 0, validatedProgressM: 0,
    checkpointM: 0, nextCheckpointM: INTERVAL_CHECKPOINT_M - ((options.canonicalChainageOffsetM ?? 0) % INTERVAL_CHECKPOINT_M), checkpointEvents: [],
    rivals: mode === 'campaign' || options.rivals ? createRivals(options.vehicleIds ?? [options.carId], FIELD_PACE_SCALE[options.difficulty ?? 'balanced']) : [],
    traffic: createTraffic(seed), pursuit: createPursuit(options.difficulty ?? 'balanced'), weather: regionalWeather(seed, season, initialWeather, options.weatherModel),
    director: createDirector(seed), story: createStory(mode === 'campaign'),
    stats: { distanceM: 0, peakSpeedMps: 0, energyUsed: 0, energyUnit: 'MJ', collisions: 0, retries: 0, objectivesCompleted: 0 },
    finishRank: null, finishTimeS: null, cinematicS: 0, datasetId: null, routeHash: null,
    wallet: createWallet(options.startingCredits ?? 0),
    ...(mode === 'free-drive' && options.police ? { police: true as const } : {}),
    ...(options.scenery ? { scenery: options.scenery } : {}),
    ...(options.weatherModel ? { weatherModel: options.weatherModel } : {}),
  };
  if (options.timeOfDay) setTimeOfDay(drive, options.timeOfDay);
  return drive;
}
function validateRoute(route: RouteMetadata): void {
  for (const [name, value] of Object.entries({ lengthM: route.lengthM, availableLengthM: route.availableLengthM })) assertFinite(value, name);
  if (!route.id || !route.hash || route.lengthM <= 0 || route.availableLengthM <= 0 || route.availableLengthM > route.lengthM + .01) throw new Error('Invalid route metadata');
  if (route.complete && route.availableLengthM !== route.lengthM) throw new Error('A complete route must have matching canonical and available lengths');
  let last = -1;
  for (const chapter of route.chapters ?? []) {
    chapterById(chapter.id); assertFinite(chapter.startM, 'chapter start');
    if (chapter.startM < last || chapter.startM < 0 || chapter.startM > route.lengthM) throw new Error('Chapter markers must be ordered and inside the route');
    last = chapter.startM;
  }
  last = -1;
  for (const place of route.placeCheckpoints ?? []) {
    assertFinite(place.startM, 'place checkpoint');
    if (!place.id || place.startM <= last || place.startM <= 0 || place.startM > route.lengthM) throw new Error('Place checkpoints must be named, ordered and inside the route');
    last = place.startM;
  }
}
/** Older saves have no wallet: they start with $0 (migration on first use). */
export function campaignWallet(state: CampaignState): WalletState {
  state.wallet ??= createWallet(0);
  return state.wallet;
}
function addCheckpoint(state: CampaignState, progressM: number, kind: CheckpointEvent['kind'], id: string): void {
  state.checkpointM = Math.max(state.checkpointM, progressM);
  awardCheckpoint(campaignWallet(state), kind);
  state.checkpointEvents.push({ id, progressM, kind, elapsedS: state.elapsedS });
  // The consumer drains events each frame. Retain a bound if a storage failure stalls it.
  if (state.checkpointEvents.length > 64) state.checkpointEvents.shift();
}
/** Mutates authoritative state once per fixed physics tick. It never advances while paused.
 * Route chainage must come from the authoritative road graph, not travelled distance.
 */
export function stepCampaign(state: CampaignState, dt: number, player: PlayerTelemetry, route: RouteMetadata): void {
  assertStep(dt);
  validateRoute(route);
  for (const [name, value] of Object.entries(player)) if (typeof value === 'number') assertFinite(value, `player.${name}`);
  if (state.paused) calgarySettledS.delete(state);
  if (state.paused || dt === 0 || state.status === 'finished' || state.status === 'restart-required' || state.status === 'coverage-end') return;
  if (state.datasetId !== null && (state.datasetId !== route.id || state.routeHash !== route.hash)) throw new Error('The saved route dataset is incompatible with this world');
  state.datasetId = route.id; state.routeHash = route.hash;
  // Standing start: the field is held on the grid and the race clock does not run until GO.
  if (state.start && !raceStarted(state)) { advanceRaceStart(state.start, dt); return; }
  if (state.status === 'cinematic') {
    if (!route.calgaryBoardingBay || !hasCalgaryRouteCoverage(state, route)) throw new Error('Calgary cinematic requires verified route and boarding coverage');
    state.cinematicS += dt;
    if (state.cinematicS >= 12) completeFinale(state);
    return;
  }
  const travelled = player.distanceDeltaM ?? Math.abs(player.speedMps) * dt;
  if (travelled < 0 || travelled > 200 * dt + 2) throw new Error('Invalid physical travel distance for fixed timestep');
  if ((player.energyUsed ?? 0) < 0) throw new Error('Energy use cannot be negative');
  state.elapsedS += dt;
  state.worldUtcMs = state.startUtcMs + state.elapsedS * 1000;
  const previousProgress = state.progressM, previousValidated = state.validatedProgressM;
  const candidate = clamp(player.progressM, 0, route.availableLengthM);
  // Reject jumps, including a town-road projection snapping far ahead on the highway.
  const plausibleAdvance = Math.max(.5, Math.abs(player.speedMps) * dt * 1.75 + .25, Math.min(8, player.progressStepM ?? 0));
  const delta = candidate - previousProgress;
  // One refused jump (the inside of a sharp corner, off the pavement) must not stop progress for good: the gap only
  // grows from there. Once the position has moved on as a car does, on the road and still near, it counts again.
  const refused = refusedProgress.get(state);
  const steadyS = Math.abs(delta) > plausibleAdvance && player.onRoad !== false && refused && Math.abs(candidate - refused.candidateM) <= plausibleAdvance ? refused.steadyS + dt : 0;
  if (Math.abs(delta) <= plausibleAdvance) refusedProgress.delete(state); else refusedProgress.set(state, { candidateM: candidate, steadyS });
  if (Math.abs(delta) <= plausibleAdvance || (steadyS >= PROGRESS_RESYNC_S && Math.abs(delta) <= PROGRESS_RESYNC_MAX_M)) {
    state.progressM = candidate;
    if (player.onRoad !== false && route.progressIsContinuous !== false) state.validatedProgressM = Math.max(state.validatedProgressM, candidate);
  }
  state.stats.distanceM += travelled;
  state.stats.peakSpeedMps = Math.max(state.stats.peakSpeedMps, Math.abs(player.speedMps));
  state.stats.energyUsed += Math.max(0, player.energyUsed ?? 0);
  if ((player.collisionSeverity ?? 0) > 0) state.stats.collisions++;
  stepWallet(campaignWallet(state), state.validatedProgressM - previousValidated, (player.collisionSeverity ?? 0) > 0);
  if (state.weatherModel === 'regional') stepRegionalWeather(state.weather, dt, state.elapsedS, state.season, state.progressM); else stepWeather(state.weather, dt, state.elapsedS, state.season, route.region ?? 'Coastal British Columbia');
  stepRivals(state.rivals, dt, state.elapsedS, route, weatherGrip(state.weather), route.physicalRivalIds, state.traffic.agents);
  stepTraffic(state.traffic, dt, { ...trafficEnvironment(state, route, player.speedMps), obstacles: player.onRoad === false ? [] : [{ progressM: state.progressM, speedMps: Math.max(0, player.speedMps), lane: player.lane ?? 0, direction: 1, lengthM: 4.8 }] });
  stepPursuit(state.pursuit, dt, state.elapsedS, player, hasPolice(state), route.roadSpeedMps);
  // The only damage rule that stops a run is a totalled car (src/vehicles/totalled.ts); any
  // other damage is limp-on. Being caught by the fictional race response is a separate rule.
  if (player.totalled === true || state.pursuit.stage === 'caught') {
    calgarySettledS.delete(state);
    state.status = 'restart-required';
    if (state.mode === 'campaign') stepDirector(state.director, dt, state.elapsedS, player, state.stats.collisions, state.rivals, state.weather, { availableLengthM: route.availableLengthM, gameplayStatus: state.status });
    return;
  }
  const due: Array<{ progressM: number; kind: CheckpointEvent['kind']; id: string }> = [];
  // A run saved when checkpoints came every 25 km waits for the next 10 km mark instead.
  const intervalOffsetM = route.canonicalChainageOffsetM ?? 0;
  // Counted from where this step began, so a mark crossed within the step is still reached, and never the old 25 km mark itself.
  const nextMarkM = (Math.floor((previousValidated + intervalOffsetM) / INTERVAL_CHECKPOINT_M) + 1) * INTERVAL_CHECKPOINT_M - intervalOffsetM;
  const canonicalNext = (state.nextCheckpointM + intervalOffsetM) / INTERVAL_CHECKPOINT_M;
  if (state.nextCheckpointM > nextMarkM + 1e-6 || Math.abs(canonicalNext - Math.round(canonicalNext)) > 1e-6) state.nextCheckpointM = nextMarkM;
  while (state.validatedProgressM >= state.nextCheckpointM) {
    const canonicalM = Math.round(state.nextCheckpointM + (route.canonicalChainageOffsetM ?? 0));
    due.push({ progressM: state.nextCheckpointM, kind: 'interval', id: `km-${canonicalM / 1000}` });
    state.nextCheckpointM += INTERVAL_CHECKPOINT_M;
  }
  // A named place is reached once, when validated progress first passes it.
  for (const place of route.placeCheckpoints ?? []) {
    if (place.startM > previousValidated && place.startM <= state.validatedProgressM) due.push({ progressM: place.startM, kind: 'place', id: `place-${place.id}` });
  }
  for (const item of due.sort((a, b) => a.progressM - b.progressM)) addCheckpoint(state, item.progressM, item.kind, item.id);
  for (const marker of route.chapters ?? []) {
    if (state.validatedProgressM >= marker.startM && enterChapter(state.story, marker.id)) addCheckpoint(state, marker.startM, 'chapter', `chapter-${marker.id}`);
  }
  // The story belongs to the race: a free drive passes its places without the voices (and an older save of one falls silent).
  if (state.mode !== 'campaign' && state.story.visible) dismissStory(state.story);
  if (state.mode === 'campaign') {
    stepStory(state.story, dt, state.rivals);
    if (stepDirector(state.director, dt, state.elapsedS, { ...player, progressM: state.validatedProgressM }, state.stats.collisions, state.rivals, state.weather, {
      availableLengthM: route.availableLengthM, region: route.region, chapterId: state.story.chapterId,
      roadSpeedMps: route.roadSpeedMps, gameplayStatus: state.status, pursuitStage: state.pursuit.stage, storyVisible: state.story.visible,
    })) state.stats.objectivesCompleted++;
  }
  if (!route.complete && route.availableLengthM - state.progressM < .5) {
    calgarySettledS.delete(state);
    state.status = 'coverage-end'; state.paused = true; return;
  }
  // A development excerpt can never certify a finish or enter the ending sequence.
  const bay = route.calgaryBoardingBay;
  if (state.status === 'racing' && player.onRoad === true && bay && hasCalgaryRouteCoverage(state, route)) {
    state.status = 'finale'; addCheckpoint(state, route.lengthM, 'finale', 'final-approach');
    state.story.objective = 'Stop in the marked boarding bay at the fictional airfield.';
    return; // Preserve the approach checkpoint before switching to the cinematic.
  }
  if (state.status !== 'finale') return;
  if (!bay || !player.calgaryArrival || player.onRoad !== true
      || !canBoardCalgaryFlight(state, route, bay, player.calgaryArrival)) {
    calgarySettledS.delete(state);
    return;
  }
  const settledS = (calgarySettledS.get(state) ?? 0) + dt;
  if (settledS + 1e-12 < CALGARY_BOARDING_SETTLE_S) {
    calgarySettledS.set(state, settledS);
    return;
  }
  calgarySettledS.delete(state);
  state.status = 'cinematic'; state.cinematicS = 0;
  state.finishTimeS = state.elapsedS; state.finishRank = getStandings(state).findIndex(row => row.id === 'player') + 1;
  awardFinish(campaignWallet(state), state.finishRank, state.rivals.length + 1);
}
/** Everyone who comes along too fast for a car to turn up just in front of them. */
function fastCars(state: CampaignState): { progressM: number; speedMps: number }[] {
  return [...state.rivals.filter(r => r.status === 'racing').map(r => ({ progressM: r.progressM, speedMps: Math.max(0, r.speedMps) })),
    ...(state.worldActors?.ground ?? []).filter(a => a.kind === 'police' && a.direction > 0).map(a => ({ progressM: a.progressM, speedMps: Math.max(0, a.vehicle.speedMps) }))];
}
/** How far from the player a closure still tells the abstract traffic where to wait: past this it is out of the spawn reach. */
export const TRAFFIC_STOP_REACH_M = 2000;
/** A scene the player has just gone through still holds the cars queued behind him, so its stop reaches back this far. */
export const TRAFFIC_STOP_BEHIND_M = 400;
/**
 * Where the traffic without a body waits for a roadworks closure: a car in a lane that is shut stops at the line, so it never
 * drives through the cones and is never promoted into them. Where one open lane serves both directions, the direction whose
 * light is red waits at its own line as well: a car with no body cannot see a signal, and without that it drives into the one
 * lane on the other side's turn and meets whatever is already in there.
 */
export function closureTrafficStops(state: CampaignState, route: RouteMetadata): TrafficEnvironment['stops'] {
  const closures = route.laneClosures; if (!closures) return undefined;
  const lanes = route.trafficLanes ?? DEFAULT_TRAFFIC_LANES, out: { lane: number; progressM: number; active: boolean }[] = [];
  for (const scene of closures.scenes) {
    if (!scene.lanesClosed) continue;
    const gap = scene.closedFromM - state.progressM;
    if (gap > TRAFFIC_STOP_REACH_M || gap < -TRAFFIC_STOP_BEHIND_M) continue;
    const own = lanes.filter(lane => lane.direction === 1 && lane.carriageway !== 'opposite').sort((a, b) => a.id - b.id);
    if (!own.length) continue;
    const shut = scene.side === 'right' ? own.slice(0, scene.lanesClosed) : own.slice(-scene.lanesClosed);
    const line = scene.taperFromM - CLOSURE_DRIVING.ownWaitM;
    for (const lane of shut) out.push({ lane: lane.id, progressM: line, active: true });
    // The one open lane, while it is the other direction's turn: they wait where their own bodies wait for it.
    if (scene.shared && !closures.signals(scene).theirs) for (const lane of lanes.filter(item => item.direction === -1 && item.carriageway !== 'opposite')) out.push({ lane: lane.id, progressM: scene.endM + CLOSURE_DRIVING.oncomingWaitM, active: true });
  }
  return out.length ? out : undefined;
}
function trafficEnvironment(state: CampaignState, route: RouteMetadata, speedMps: number): TrafficEnvironment {
  return { stops: closureTrafficStops(state, route), playerProgressM: state.progressM, routeLengthM: route.lengthM, availableLengthM: route.availableLengthM, lanes: route.trafficLanes, region: route.region, season: state.season, snow: state.weather.kind === 'snow', hour: localHour(state.worldUtcMs, route.longitudeDeg), grip: weatherGrip(state.weather), managedIds: route.managedTrafficIds, playerSpeedMps: speedMps, bodies: route.trafficBodies, share: route.trafficShare, keepClearOf: () => fastCars(state), ...(route.trafficPerKm !== undefined || route.trafficScale !== undefined || route.trafficShare !== undefined ? { perKm: (route.trafficPerKm ?? 2) * (route.trafficScale ?? 1) * (route.trafficShare ?? 1) } : {}) };
}
/** A car that stands on the open road has this much of its own side free behind it: nobody comes round the bend at full speed the moment the drive begins. */
const CLEAR_BEHIND_M = 260;
/** Puts the traffic on the road that a new drive finds there (fillRoad). */
export function openRoad(state: CampaignState, route: RouteMetadata): void {
  fillRoad(state.traffic, trafficEnvironment(state, route, 0));
  state.traffic.agents = state.traffic.agents.filter(agent => agent.direction < 0 || agent.progressM > state.progressM || agent.progressM < state.progressM - CLEAR_BEHIND_M);
}
/** Local hour of the day for the traffic level; the province's Pacific time where the road's longitude is not given. */
function localHour(utcMs: number, longitudeDeg = -121): number {
  const zone = timeZoneAt(longitudeDeg), slot = Math.floor(utcMs / 900_000);
  // The platform's time-zone lookup is slow for a fixed step, and offsets only change on quarter hours.
  if (hourCache.slot !== slot || hourCache.zone !== zone.iana) { hourCache.slot = slot; hourCache.zone = zone.iana; hourCache.offsetMinutes = offsetMinutesAt(zone, utcMs); }
  return new Date(utcMs + hourCache.offsetMinutes * 60_000).getUTCHours();
}
const hourCache = { slot: NaN, zone: '', offsetMinutes: 0 };
export function setPaused(state: CampaignState, paused: boolean): void {
  state.paused = paused;
  if (paused) calgarySettledS.delete(state);
}
export function skipStory(state: CampaignState): void { dismissStory(state.story); }
export function completeFinale(state: CampaignState): void {
  if (state.status !== 'cinematic') throw new Error('Finale has not been entered through its valid trigger');
  state.status = 'finished'; state.pursuit.heat = 0; state.pursuit.stage = 'calm';
  state.pursuit.requestedGroundUnits = 0; state.pursuit.helicopterRequested = false;
  if (state.pursuit.wanted) state.pursuit.wanted = createWanted();
}
export function drainCheckpointEvents(state: CampaignState): CheckpointEvent[] {
  const events = state.checkpointEvents; state.checkpointEvents = []; return events;
}
export function restoreCheckpoint(snapshot: CampaignState, retries: number): CampaignState {
  const restored = structuredClone(snapshot);
  if (!Number.isSafeInteger(retries) || retries < 0) throw new Error('Retry count must be a nonnegative integer');
  restored.stats.retries = retries; restored.paused = true;
  if (restored.status === 'restart-required') throw new Error('Cannot restore a failed checkpoint snapshot');
  return restored;
}
export interface Standing { id: string; name: string; carId: string; progressM: number; status: string; finishTimeS: number | null }
function compareStandingIds(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0; }
function standingGroup(row: Standing): number {
  if (row.finishTimeS !== null) return 0;
  if (row.status === 'failed' || row.status === 'restart-required') return 3;
  if (row.status === 'queued') return 2;
  return 1;
}
/** Everyone by where they are now: a player who has driven back is placed there, not at their farthest point, as the rivals are. */
export function getStandings(state: CampaignState): Standing[] {
  const rows: Standing[] = [
    { id: 'player', name: 'You', carId: state.carId, progressM: Math.min(state.progressM, state.validatedProgressM), status: state.status, finishTimeS: state.finishTimeS },
    ...state.rivals.map(r => ({ id: r.id, name: r.name, carId: r.carId, progressM: r.progressM, status: r.status, finishTimeS: r.finishTimeS })),
  ];
  const releaseS = new Map(state.rivals.map(r => [r.id, r.releaseS]));
  return rows.sort((a, b) => {
    const group = standingGroup(a) - standingGroup(b);
    if (group !== 0) return group;
    if (a.finishTimeS !== null && b.finishTimeS !== null) return a.finishTimeS - b.finishTimeS || compareStandingIds(a.id, b.id);
    if (a.status === 'queued' && b.status === 'queued') return (releaseS.get(a.id) ?? 0) - (releaseS.get(b.id) ?? 0) || compareStandingIds(a.id, b.id);
    return b.progressM - a.progressM || compareStandingIds(a.id, b.id);
  });
}
