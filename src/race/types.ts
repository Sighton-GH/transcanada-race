import type { WalletState } from './wallet';
import type { TrafficState, TrafficLane } from '../ai/traffic';
import type { WorldActorsState } from '../ai/world-actors';
import type { RoadShape } from '../ai/rival-pace';
import type { LaneClosures } from '../ai/lane-closures';
import type { RoadScenePlan } from '../world/road-scenes';
import type { VehicleState } from '../vehicles/types';
import type { CalgaryArrival, CalgaryBoardingBay } from './calgary-boarding';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
/** A dressing of the scenery that is not a season. Christmas is always a winter; it changes what is drawn, never grip or collision. */
export type SceneryMode = 'christmas';
/** The sun and sky that are drawn: a day and night that pass quickly, or one of them held. */
export type TimeOfDayMode = 'cycle' | 'day' | 'night';
export type WeatherKind = 'clear' | 'rain' | 'fog' | 'snow';
export type PursuitDifficulty = 'relaxed' | 'balanced' | 'relentless';
export type CampaignStatus = 'racing' | 'coverage-end' | 'restart-required' | 'finale' | 'cinematic' | 'finished';
export type RivalStatus = 'queued' | 'racing' | 'servicing' | 'finished' | 'failed';
export interface HistoryEntry { kind: string; elapsedS: number; progressM: number; detail: string }
export interface RivalTraits { pace: number; caution: number; efficiency: number; consistency: number }
export interface RivalState {
  id: string; name: string; bio: string; carId: string; colour: string; traits: RivalTraits;
  progressM: number; speedMps: number; lane: number; energy: number; energyUsed: number;
  damage: number; nitro: number; elapsedS: number; releaseS: number; status: RivalStatus;
  maxSpeedMps: number; accelerationMps2: number; consumptionPerMetre: number;
  checkpointM: number; serviceRemainingS: number; nextServiceM: number | null;
  finishTimeS: number | null; history: HistoryEntry[]; vehicle: VehicleState;
}
export interface PursuitState {
  activeUnits?: number;
  difficulty: PursuitDifficulty; heat: number;
  stage: 'calm' | 'noticed' | 'active' | 'escalated' | 'intense' | 'cooldown' | 'caught';
  quietS: number; captureS: number; requestedGroundUnits: number; helicopterRequested: boolean;
  lastIncidentS: number; incidents: number;
  /** Laws broken this run (src/ai/pursuit.ts). Optional so saves from before the wanted level still load. */
  wanted?: WantedState;
}
/** Kinds of fictional traffic offence the wanted level counts. */
export type OffenceKind = 'ramming' | 'hit-run' | 'cut-off' | 'dangerous-pass' | 'closed-lane' | 'tailgating' | 'speeding' | 'wrong-way' | 'collision' | 'ramming-police' | 'evading';
export interface WantedState {
  crashM?: number;
  /** Offences currently on record. Police respond once this reaches the difficulty's threshold. */
  offences: number;
  /** Every offence this run, never reduced; for the results and tests. */
  total: number;
  /** Bumped on each offence or escape, so the HUD can announce it once. */
  serial: number;
  lastEvent: OffenceKind | 'withdrew' | 'chase' | 'escaped' | 'cleared' | null;
  /** Seconds the player has been in each ongoing offence (negative while waiting for a repeat). */
  speedingS: number; wrongWayS: number; evadingS: number;
  /** Offences the speeding going on now has counted for (more the faster), so that going faster still adds the rest at once. */
  speedingCount?: number;
  /** Seconds before another collision can count, so one crash is one offence. */
  collisionCooldownS: number;
  /** Clean driving towards forgiving one offence, and time out of police sight during a chase. */
  fadeS: number; unseenS: number;
  /** Police have seen the player since this chase began, so losing them can end it. */
  spotted: boolean;
  /** Seconds left after an escape in which a passing patrol does not start a new chase on sight. */
  graceS?: number;
}
export interface WeatherState {
  kind: WeatherKind; target: WeatherKind; intensity: number; wetness: number; fog: number;
  temperatureC: number; windMps: number; nextChangeS: number; rng: number;
  /** Optional v1 extension: the speed the wind is moving to, so that it does not step from one change to the next. Absent in drives from before it, whose wind stays as it was until the weather next changes. */
  windTargetMps?: number;
}
export interface DirectorEvent {
  id: string; type: 'clean-sector' | 'reserve-run' | 'rival-duel' | 'rhythm' | 'weather-window';
  title: string; description: string; startS: number; startM: number; deadlineS: number;
  targetM: number; targetRivalId: string | null; incidentCountAtStart: number;
  completed: boolean; failed: boolean;
  templateId?: string; region?: string; chapterId?: string;
  lastSampleS?: number; lastPlayerM?: number; lastRivalM?: number;
  outcomeReason?: 'completed' | 'deadline' | 'collision' | 'vehicle-unavailable' | 'rival-unavailable' | 'rival-finished-first' | 'resource-target' | 'condition-target' | 'interrupted';
}
export interface DirectorState {
  rng: number; nextEventS: number; serial: number; active: DirectorEvent | null;
  history: DirectorEvent[]; lastTypes: string[]; nextEventM?: number; lastTemplateIds?: string[];
}
export interface DialogueBeat { speaker: string; text: string; durationS: number }
export interface ChapterDefinition { id: string; title: string; region: string; speaker: string; text: string; objective: string; beats: readonly DialogueBeat[] }
export interface StoryState {
  chapterId: string; visited: string[]; visible: boolean; currentText: string; speaker: string; objective: string;
  /** Optional in legacy v1 saves; new saves retain exact chapter-local presentation time. */
  presentation?: { beatIndex: number; beatElapsedS: number; completed: boolean };
}
export interface CampaignStats {
  distanceM: number; peakSpeedMps: number; energyUsed: number; collisions: number;
  /** Missing in legacy development saves; runtime migrates from preserved L/kWh counters. */
  energyUnit?: 'MJ';
  retries: number; objectivesCompleted: number;
}
export interface CheckpointEvent { id: string; progressM: number; elapsedS: number; kind: 'interval' | 'chapter' | 'place' | 'finale' }
export interface CampaignState {
  surroundings?:import("./surroundings").Surroundings;
  checkpointHold?: boolean;
  schemaVersion: 1; runId: string; carId: string; mode: 'campaign' | 'free-drive'; seed: number;
  season: Season; startUtcMs: number; elapsedS: number; worldUtcMs: number;
  paused: boolean; status: CampaignStatus; progressM: number; validatedProgressM: number;
  checkpointM: number; nextCheckpointM: number; checkpointEvents: CheckpointEvent[];
  rivals: RivalState[]; traffic: TrafficState; pursuit: PursuitState; weather: WeatherState; director: DirectorState;
  story: StoryState; stats: CampaignStats; finishRank: number | null; finishTimeS: number | null;
  cinematicS: number; datasetId: string | null; routeHash: string | null;
  /** Optional v1 extension: complete persistent civilian/police/aircraft states. */
  worldActors?: WorldActorsState;
  /** Optional v1 extension: Freeplay with police (src/race/game-mode.ts). A race always has them and never says so. */
  police?: true;
  /** Optional v1 extension: how often this Freeplay drive went on from another place on the map (src/race/jump.ts). */
  jumps?: number;
  /** Optional v1 extension (round 6): race money for instant repairs. Older saves have none and start at $0. */
  wallet?: WalletState;
  /** Optional v1 extension: the standing start (src/race/race-start.ts). Absent means the race has started. */
  start?: RaceStartState;
  /** Optional v1 extension: special scenery the drive began with. Absent means the scenery of the season. */
  scenery?: SceneryMode;
  /** Optional v1 extension: scenery picked during the drive (src/race/drive-look.ts), over the one it began with. */
  sceneryNow?: 'season' | SceneryMode;
  /** Optional v1 extension: season drawn since it was picked during the drive (src/race/drive-look.ts). `season` stays the one it began in. */
  seasonNow?: Season;
  /** Optional v1 extension: the weather follows the region the car is in (src/race/regional-weather.ts). Absent in drives from before it, whose weather goes on as it did. */
  weatherModel?: 'regional';
  /** Optional v1 extension: the time drawn at `atS` of the drive, and how it goes on. Absent means the drive's own clock. */
  timeOfDay?: { mode: TimeOfDayMode; utcMs: number; atS: number };
  /** Optional v1 extension: where the roadworks and crash scenes of this drive are (src/world/road-scenes.ts). Absent means none. */
  roadScenes?: RoadScenePlan;
}
/** Time the field has spent on the start grid; GO is given at `START_HOLD_S`. */
export interface RaceStartState { heldS: number }
export interface RouteMetadata {
  id: string; hash: string; lengthM: number; availableLengthM: number; complete: boolean;
  calgaryBoardingBay?: CalgaryBoardingBay;
  chapters?: ReadonlyArray<{ id: string; startM: number }>;
  /** Named place checkpoints of a race leg (src/race/legs.ts), in road order. */
  placeCheckpoints?: ReadonlyArray<{ id: string; name: string; startM: number }>;
  /** Longitude of the section, for its local time of day. */
  longitudeDeg?: number;
  region?: string; trafficLanes?: readonly TrafficLane[]; roadSpeedMps?: number; roadSpeedAt?: (m: number) => number;
  /** Vehicles per km each way at midday here, and the share of them this device is given (src/ai/traffic-density.ts). */
  trafficPerKm?: number; trafficScale?: number; /** Vehicles the physics has room for besides the player's. */ trafficBodies?: number; /** Share of the traffic at this graphics level. */ trafficShare?: number;
  servicePointsM?: readonly number[];
  /** Canonical station at local route zero. Saved progress still uses local metres. */
  canonicalChainageOffsetM?: number;
  /** True only when ALL intervening route packages and collision surfaces are validated. */
  progressIsContinuous?: boolean;
  /** Centreline curvature (1/m) at a local chainage, so far-off rivals slow for bends (src/ai/rival-pace.ts). */
  curvatureAt?: RoadShape;
  /** Roadworks and crash scenes of this drive, as every driver takes them into account (src/ai/lane-closures.ts). */
  laneClosures?: LaneClosures;
  /** Near rivals already advanced by Rapier this tick; never integrate them twice. */
  physicalRivalIds?: ReadonlySet<string>;
  /** Actors advanced once by the world manager/shared physics, excluded from coarse traffic integration. */
  managedTrafficIds?: ReadonlySet<string>;
}
export interface PlayerTelemetry {
  drivingEvent?: OffenceKind;
  impactAtFault?: boolean;
  progressM: number; speedMps: number; distanceDeltaM?: number;
  /** Largest honest change of progress this step (plausibleProgressStep): away from the centre line a sharp road vertex moves it further than the distance driven. */
  progressStepM?: number;
  /** Structural damage share, 0 to 1. Informational: a damaged car keeps racing (limp-on). */
  damage?: number;
  /** The car is totalled (src/vehicles/totalled.ts): the only damage outcome that stops the run. */
  totalled?: boolean;
  /** Gross consumed energy delta in MJ, never a sum of litres and kWh. */
  energyUsed?: number; energyFraction?: number; collisionSeverity?: number;
  onRoad?: boolean; lane?: number; nearbyPursuers?: number; serviceActive?: boolean;
  calgaryArrival?: CalgaryArrival;
  /** A fictional game incident, never real enforcement metadata. */
  raceIncident?: boolean;
  /** Driving on while a responding unit with its lights on is close behind or beside the player. */
  failingToStop?: boolean;
  /** A responding unit (or the helicopter's searchlight) can see the player this step. */
  seenByPolice?: boolean;
  /**
   * Who could report an offence right now: a police unit, an ordinary driver close by, or nobody. An offence
   * nobody sees does not count. Absent (tests, older callers) means it is counted as reported.
   */
  witness?: 'police' | 'public' | 'none';
  /** Moving against the road's direction of travel. */
  wrongWay?: boolean;
  /** What the player hit when collisionSeverity is above zero. */
  collisionWith?: 'police' | 'vehicle' | 'object';
}
export interface CampaignOptions {
  carId: string; seed?: number; season?: Season; difficulty?: PursuitDifficulty;
  startUtcMs?: number; mode?: 'campaign' | 'free-drive'; vehicleIds?: readonly string[];
  /** Freeplay only: whether there are police and other racers. A race always has both. */
  police?: boolean; rivals?: boolean;
  initialWeather?: WeatherKind;
  /** Special scenery; Christmas sets the season to winter. */
  scenery?: SceneryMode;
  /** Weather that follows the region the car is in. */
  weatherModel?: 'regional';
  /** Absent: the sun follows the drive's own clock. */
  timeOfDay?: TimeOfDayMode;
  /** Canonical station at local route zero. Saved progress still uses local metres. */
  canonicalChainageOffsetM?: number;
  /** Money carried over from the previous stage. */
  startingCredits?: number;
}
