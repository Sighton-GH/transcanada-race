import type { TrafficState, TrafficLane } from '../ai/traffic';
import type { VehicleState } from '../vehicles/types';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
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
  difficulty: PursuitDifficulty; heat: number;
  stage: 'calm' | 'noticed' | 'active' | 'escalated' | 'intense' | 'cooldown' | 'caught';
  quietS: number; captureS: number; requestedGroundUnits: number; helicopterRequested: boolean;
  lastIncidentS: number; incidents: number;
}
export interface WeatherState {
  kind: WeatherKind; target: WeatherKind; intensity: number; wetness: number; fog: number;
  temperatureC: number; windMps: number; nextChangeS: number; rng: number;
}
export interface DirectorEvent {
  id: string; type: 'clean-sector' | 'reserve-run' | 'rival-duel' | 'rhythm' | 'weather-window';
  title: string; description: string; startS: number; startM: number; deadlineS: number;
  targetM: number; targetRivalId: string | null; incidentCountAtStart: number;
  completed: boolean; failed: boolean;
}
export interface DirectorState {
  rng: number; nextEventS: number; serial: number; active: DirectorEvent | null;
  history: DirectorEvent[]; lastTypes: string[];
}
export interface ChapterDefinition { id: string; title: string; region: string; speaker: string; text: string; objective: string }
export interface StoryState { chapterId: string; visited: string[]; visible: boolean; currentText: string; speaker: string; objective: string }
export interface CampaignStats {
  distanceM: number; peakSpeedMps: number; energyUsed: number; collisions: number;
  retries: number; objectivesCompleted: number;
}
export interface CheckpointEvent { id: string; progressM: number; elapsedS: number; kind: 'interval' | 'chapter' | 'finale' }
export interface CampaignState {
  schemaVersion: 1; runId: string; carId: string; mode: 'campaign' | 'free-drive'; seed: number;
  season: Season; startUtcMs: number; elapsedS: number; worldUtcMs: number;
  paused: boolean; status: CampaignStatus; progressM: number; validatedProgressM: number;
  checkpointM: number; nextCheckpointM: number; checkpointEvents: CheckpointEvent[];
  rivals: RivalState[]; traffic: TrafficState; pursuit: PursuitState; weather: WeatherState; director: DirectorState;
  story: StoryState; stats: CampaignStats; finishRank: number | null; finishTimeS: number | null;
  cinematicS: number; datasetId: string | null; routeHash: string | null;
}
export interface RouteMetadata {
  id: string; hash: string; lengthM: number; availableLengthM: number; complete: boolean;
  chapters?: ReadonlyArray<{ id: string; startM: number }>;
  region?: string; trafficLanes?: readonly TrafficLane[]; roadSpeedMps?: number; servicePointsM?: readonly number[];
  /** True only when ALL intervening route packages and collision surfaces are validated. */
  progressIsContinuous?: boolean;
  /** Near rivals already advanced by Rapier this tick; never integrate them twice. */
  physicalRivalIds?: ReadonlySet<string>;
}
export interface PlayerTelemetry {
  progressM: number; speedMps: number; distanceDeltaM?: number; damage?: number;
  energyUsed?: number; energyFraction?: number; collisionSeverity?: number;
  onRoad?: boolean; lane?: number; nearbyPursuers?: number; inFinaleTrigger?: boolean;
  /** A fictional game incident, never real enforcement metadata. */
  raceIncident?: boolean;
}
export interface CampaignOptions {
  carId: string; seed?: number; season?: Season; difficulty?: PursuitDifficulty;
  startUtcMs?: number; mode?: 'campaign' | 'free-drive'; vehicleIds?: readonly string[];
  initialWeather?: WeatherKind;
}
