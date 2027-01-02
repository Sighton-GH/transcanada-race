import {validCollapse} from '../vehicles/crumple';
import { validSourceRevision,validGeometrySupportHash } from '../world/source-revision';
import {validSurroundings} from './surroundings';
import {validFlats} from "../vehicles/puncture";
import {validTrailerPoses,validHitches} from "../vehicles/traffic-rigs";
import { HELICOPTER_LIMITS } from '../ai/helicopter';
import type { Vec3, WheelId, VehicleCosmetics, DamageState, ServiceState } from '../vehicles/types';
import { getVehicleDefinition } from '../vehicles/definitions';
import { SUPPORT_TRUCK, validSupportTruck } from '../vehicles/service';
import { isActorModel, type WorldActorModel } from '../ai/actor-models';
import type { WeatherState } from './types';
import { assertJsonValue, ROAD_GEOMETRY_VERSION, validRoadGeometryVersion, type RoadGeometryVersion } from '../storage/save';
import { clamp } from './random';
import { validScenePlan, type RoadScenePlan } from '../world/road-scenes';
import type { RecoveryCue } from './recovery-visuals';
import { MAX_REPLAY_IMPACTS_PER_FRAME, validReplayImpact, validReplayImpacts, type ReplayImpact } from './replay-impacts';
import { validReplayWheelSound, sampleWheelSound, type ReplayWheelSound } from './replay-wheel-sound';
import { MAX_REPLAY_CREW_ACTORS, sampleReplayCrew, validReplayCrew, type ReplayCrew } from './replay-crew';
import { validRecordedRoadFilm, type RecordedRoadFilm } from './replay-road-film';
export interface ReplayVehicleSound {
  rpm: number; load: number; gear: number; slip: number; turbo: number; nitro: boolean;
}
export interface ReplayVehiclePresentation {
  collapse?:import('../vehicles/crumple').Collapse;
  impactClock?:number;
  /** Cockpit assist indicators; absent in legacy recordings and when inactive. */
  cruiseActive?: boolean; limiterEnabled?: boolean;
  cosmetics: VehicleCosmetics; damage: DamageState; service: ServiceState;
  accelerationMps2: number; fuelL: number; batteryKwh: number; nitro: number;
  temperatureC: number; brakeTemperatureC: number;
}
/** x/y/z are stable world-frame metre doubles, never renderer-rebased floats. */
export interface ReplayVehicle {
  rearOpen?:number;loading?:number;doorAngle?:number;outside?:boolean;
  hitches?:number[];trailerPoses?:number[];
  id: string; carId: string; x: number; y: number; z: number; heading: number;
  speedMps: number; steer: number; wheelAngle: number; damage: number;
  rotation?: { x: number; y: number; z: number; w: number };
  paint?: string;
  /** Accumulated road grime and snow; absence is a clean coating. */
  film?: RecordedRoadFilm;
  /** Actual rendered roadside crew, not authoritative simulation state. */
  crewVisual?: ReplayCrew;
  /** Grounded tyre contact and per-wheel audible slip; older files use aggregate sound. */
  wheelSound?: ReplayWheelSound;
  presentation?: ReplayVehiclePresentation;
  /** For traffic and police, recorded without a presentation: brake lights on, and what is broken when anything is. */
  braking?: boolean; hurt?: DamageState;
  /** Preserve actual wreck state near the rounded damage threshold; older recordings infer it from damage. */
  destroyed?: boolean;
  velocity?: Vec3; sound?: ReplayVehicleSound;
  actorKind?: 'civilian' | 'police'; model?: WorldActorModel; emergencyLights?: boolean; lightPhaseS?: number;
  /** Visible roadside speed observer's actual remaining boarding time. */
  speedObserverS?: number;
  /** Visible crash-recovery equipment; absent in older recordings and ordinary traffic. */
  recovery?: RecoveryCue;
  /** False when the response lamps remain on but the siren is silent. Older recordings use lamp state. */
  siren?: boolean;
  /** Ordinary turn signal. Absent in older recordings or when neither side is selected. */
  indicator?: 'left' | 'right';
  /** Hazard lights: a driver at a crash scene or queued at a road closure. */
  hazards?: boolean;
  wheels?: Partial<Record<WheelId, { angleRad: number; compressionM: number; angularSpeedRad: number }>>;
}
export interface ReplayAircraft {
  id: string; position: Vec3; velocity: Vec3; heading: number; bankRad: number; rotorAngleRad: number; rotorSpeedRadS: number;
  phase: 'arriving' | 'tracking' | 'departing' | 'disabled'; searchlight: boolean; lineOfSight: boolean;
}
import {validCargo,type CargoPose} from '../world/scene-loads';
export interface ReplayFrame {
  cargo?:CargoPose[];
  /** Player collisions since the preceding sampled frame, at physical drive-clock time. */
  impacts?: ReplayImpact[];
  /** Actual player water contact; absence is the dry legacy default. */
  waterContact?: true;
  surroundings?:import("./surroundings").Surroundings;
  timeS: number; worldUtcMs: number; progressM: number; pursuitHeat?: number;
  season?: 'spring' | 'summer' | 'autumn' | 'winter';
  /** Pause-menu season override; weather is raw, not pre-converted precipitation. */
  seasonNow?: 'spring' | 'summer' | 'autumn' | 'winter';
  /** Christmas scenery; absent in replays from before it and in every other drive. */
  scenery?: 'christmas';
  /** Time of day that was drawn, where it is not `worldUtcMs` (src/race/drive-look.ts). */
  skyUtcMs?: number;
  /** Roadworks and crash scenes of the drive; absent in replays from before them. */
  roadScenes?: RoadScenePlan;
  /** Non-default portable signal indications, keyed by scene; absent means the legacy default. */
  roadSignals?: { id: string; ours: boolean; theirs: boolean }[];
  /** The spike strip on the road; absent where there is none and in replays from before it. */
  strip?: { x: number; y: number; z: number; heading: number };
  vehicles: ReplayVehicle[]; aircraft?: ReplayAircraft[]; weather: WeatherState; events: string[];
}
export interface ReplayData {
  canyonVersion?: RoadGeometryVersion;
  sourceRevision?: string;
  tankHillSupportSha256?:string;
  version: 1; datasetId: string; routeHash: string; sampleHz: number;
  capacity: number; frames: ReplayFrame[];
}
export interface ReplayPlayback { timeS: number; playing: boolean; camera: 'chase' | 'cockpit' | 'free'; speed: number }
export const MAX_REPLAY_FRAMES = 1800;
export const MAX_REPLAY_BYTES = 8 * 1024 * 1024;
/** Supported serialization domains, not physics tuning. The elapsed budget is
 * over 136 years; its largest ULP is under 1µs. Unwrapped legacy angles retain
 * microradian precision. UTC covers the entire JavaScript Date domain. These
 * bounds also keep wheel-turn, weather and lighting arithmetic finite. */
export const REPLAY_NUMERIC_LIMITS = Object.freeze({
  timeS: 2 ** 32, utcMs: 8_640_000_000_000_000, positionM: 50_000_000,
  angleRad: 2 ** 32, steeringRad: Math.PI / 2, speedMps: 300,
  wheelSpeedRadS: 2000, windMps: 150, ambientTemperatureMinC: -100, ambientTemperatureMaxC: 100,
  resourceAmount: 2000,
});
const within = (value: number, min: number, max: number): boolean => Number.isFinite(value) && value >= min && value <= max;
const recordObject = (value: unknown): boolean => value !== null && typeof value === 'object' && !Array.isArray(value);
const identifier = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;
function sceneIdentities(frame: ReplayFrame): [string, string][] {
  return [...frame.vehicles.map(vehicle => [vehicle.id, `vehicle:${vehicle.carId}`] as [string, string]),
    ...(frame.aircraft ?? []).map(aircraft => [aircraft.id, 'aircraft:helicopter'] as [string, string])];
}
/** Clocks and progress keep every digit: frames are put in order by them. */
const WHOLE_KEYS: ReadonlySet<string> = new Set(['timeS', 'worldUtcMs', 'skyUtcMs', 'progressM']);
/** Characters of a number rounded to a tenth of a millimetre, as JSON writes it. */
function digits(value: number): number {
  let whole = Math.abs(value), n = value < 0 ? 1 : 0, parts = Math.round(whole % 1 * 1e4);
  whole = Math.floor(whole); do { n++; whole = Math.floor(whole / 10); } while (whole > 0);
  if (parts) { n += 5; while (parts % 10 === 0) { parts /= 10; n--; } }
  return n;
}
/**
 * A copy of a frame that shares nothing with the drive, its numbers rounded, and how many bytes of JSON it takes. Writing the
 * text and reading it back did the same, ten times a second, for several times the work.
 */
export function shortened(value: unknown, key: string, size: { bytes: number }): unknown {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) { size.bytes += 4; return null; }
    if (WHOLE_KEYS.has(key)) { size.bytes += String(value).length; return value || 0; }
    const short = Math.round(value * 1e4) / 1e4 || 0; size.bytes += digits(short); return short;
  }
  if (typeof value === 'string') { size.bytes += /^[ !#-[\]-~]*$/.test(value) ? value.length + 2 : new TextEncoder().encode(JSON.stringify(value)).byteLength; return value; }
  if (typeof value === 'boolean') { size.bytes += value ? 4 : 5; return value; }
  if (value === null || value === undefined) { size.bytes += 4; return null; }
  if (Array.isArray(value)) { size.bytes += Math.max(2, value.length + 1); return value.map(item => shortened(item, '', size)); }
  const copy: Record<string, unknown> = {}; let fields = 0;
  for (const name in value) {
    const field = (value as Record<string, unknown>)[name]; if (field === undefined) continue;
    size.bytes += name.length + 3; fields++; copy[name] = shortened(field, name, size);
  }
  size.bytes += Math.max(2, fields + 1);
  return copy;
}
/** Bounded rolling scene snapshots; independent of all authoritative campaign objects. */
export class ReplayRecorder {
  private data: ReplayData;
  private nextSampleS = 0;
  private frameBytes: number[] = [];
  private pendingImpacts:ReplayImpact[]=[];
  private bytes = 0;
  private identities = new Map<string, { model: string; frames: number }>();
  constructor(datasetId: string, routeHash: string, sampleHz = 10, capacity = MAX_REPLAY_FRAMES, sourceRevision?:string,tankHillSupportSha256?:string) {
    if (!identifier(datasetId) || !identifier(routeHash) || !Number.isFinite(sampleHz) || sampleHz < 1 || sampleHz > 30 || !Number.isSafeInteger(capacity) || capacity < 2 || capacity > MAX_REPLAY_FRAMES) throw new Error('Invalid replay configuration');
    if(!validSourceRevision(sourceRevision))throw new Error('Invalid source revision');
    if(!validGeometrySupportHash(tankHillSupportSha256))throw new Error('Invalid Tank Hill support receipt');
    this.data = { version: 1, canyonVersion: ROAD_GEOMETRY_VERSION, ...(sourceRevision && {sourceRevision}),...(tankHillSupportSha256&&{tankHillSupportSha256}), datasetId, routeHash, sampleHz, capacity, frames: [] };
  }
  shouldRecord(timeS: number): boolean { return within(timeS, 0, REPLAY_NUMERIC_LIMITS.timeS) && timeS + 1e-9 >= this.nextSampleS && timeS > (this.data.frames.at(-1)?.timeS ?? -1); }
  /** Queue one actually observed physics impact until the next sampled frame. */
  noteImpact(impact:ReplayImpact):boolean{
    const previous=this.pendingImpacts.at(-1)?.timeS??this.data.frames.at(-1)?.timeS??-1;
    if(!validReplayImpact(impact)||impact.timeS<=previous||this.pendingImpacts.length>=MAX_REPLAY_IMPACTS_PER_FRAME)return false;
    this.pendingImpacts.push({...impact});return true;
  }
  hasPendingImpact(timeS:number):boolean{return (this.pendingImpacts[0]?.timeS??Infinity)<=timeS;}
  /** Terminal stops can retain their last physical frame before the next periodic sample. */
  record(frame: ReplayFrame, terminal = false): boolean {
    validateFrame(frame);
    const last = this.data.frames[this.data.frames.length - 1];
    if (last && frame.timeS < last.timeS) throw new Error('Replay time must be monotonic; start a new recorder after checkpoint restore');
    if (!terminal && frame.timeS + 1e-9 < this.nextSampleS) return false;
    if (last && frame.timeS === last.timeS) return false;
    const due=this.pendingImpacts.findIndex(impact=>impact.timeS>frame.timeS),count=due<0?this.pendingImpacts.length:due;
    if(count)frame={...frame,impacts:[...this.pendingImpacts.slice(0,count),...(frame.impacts??[])]};
    if(!validReplayImpacts(frame.impacts,frame.timeS,last?.timeS??-1))throw new Error('Invalid replay impact times');
    const identities = sceneIdentities(frame);
    for (const [id, model] of identities) if (this.identities.has(id) && this.identities.get(id)!.model !== model) throw new Error(`Replay identity "${id}" changes model`);
    // A tenth of a millimetre is plenty for a picture, and the shorter numbers leave room for a longer replay.
    const size = { bytes: 1 }, detached = shortened(frame, '', size) as ReplayFrame, bytes = size.bytes;
    if (bytes > MAX_REPLAY_BYTES - 2048) throw new Error('One replay frame exceeds the supported scene budget');
    this.data.frames.push(detached); this.frameBytes.push(bytes); this.bytes += bytes;
    if(count)this.pendingImpacts.splice(0,count);
    for (const [id, model] of identities) this.identities.set(id, { model, frames: (this.identities.get(id)?.frames ?? 0) + 1 });
    while (this.data.frames.length > this.data.capacity || this.bytes > MAX_REPLAY_BYTES - 2048) {
      const removed = this.data.frames.shift()!; this.bytes -= this.frameBytes.shift() ?? 0;
      const first=this.data.frames[0];
      if(first&&removed.surroundings&&!first.surroundings){
        // The start of a rolling recording must be independently seekable.
        first.surroundings=removed.surroundings;
        const size={bytes:16};shortened(removed.surroundings,'',size);
        this.frameBytes[0]+=size.bytes;this.bytes+=size.bytes;
      }
      for (const [id] of sceneIdentities(removed)) {
        const identity = this.identities.get(id)!;
        if (--identity.frames === 0) this.identities.delete(id);
      }
    }
    this.nextSampleS = frame.timeS + 1 / this.data.sampleHz;
    return true;
  }
  snapshot(): ReplayData { return structuredClone(this.data); }
  clear(): void { this.data.frames.length = 0; this.frameBytes.length = 0; this.bytes = 0; this.nextSampleS = 0; this.identities.clear(); this.pendingImpacts.length=0; }
  export(): string {
    const text = JSON.stringify(this.data);
    if (new TextEncoder().encode(text).byteLength > MAX_REPLAY_BYTES) throw new Error('Replay exceeds supported storage size');
    return text;
  }
}
function validateFrame(value: unknown): asserts value is ReplayFrame {
  assertJsonValue(value);
  if (!recordObject(value)) throw new Error('Invalid replay frame');
  const frame = value as ReplayFrame;
  if (!within(frame.timeS, 0, REPLAY_NUMERIC_LIMITS.timeS)) throw new Error('Invalid replay elapsed time');
  if (!within(frame.worldUtcMs, -REPLAY_NUMERIC_LIMITS.utcMs, REPLAY_NUMERIC_LIMITS.utcMs)) throw new Error('Invalid replay UTC time');
  if (!within(frame.progressM, 0, REPLAY_NUMERIC_LIMITS.positionM)) throw new Error('Invalid replay route progress');
  if (frame.pursuitHeat !== undefined && (!Number.isFinite(frame.pursuitHeat) || frame.pursuitHeat < 0 || frame.pursuitHeat > 100)) throw new Error('Invalid replay pursuit intensity');
  if (frame.season !== undefined && !['spring', 'summer', 'autumn', 'winter'].includes(frame.season)) throw new Error('Invalid replay season');
  if (frame.seasonNow !== undefined && !['spring', 'summer', 'autumn', 'winter'].includes(frame.seasonNow)) throw new Error('Invalid replay season override');
  if (frame.skyUtcMs !== undefined && !within(frame.skyUtcMs, -REPLAY_NUMERIC_LIMITS.utcMs, REPLAY_NUMERIC_LIMITS.utcMs)) throw new Error('Invalid replay time of day');
  if (frame.scenery !== undefined && frame.scenery !== 'christmas') throw new Error('Invalid replay scenery');
  if(!validCargo(frame.cargo))throw new Error('Invalid replay load');
  if(frame.surroundings!==undefined&&!validSurroundings(frame.surroundings))throw new Error('Invalid replay surroundings');
  if (frame.roadScenes !== undefined && !validScenePlan(frame.roadScenes)) throw new Error('Invalid replay road scenes');
  if (!validReplayImpacts(frame.impacts,frame.timeS)) throw new Error('Invalid replay impact cues');
  if (frame.waterContact !== undefined && frame.waterContact !== true) throw new Error('Invalid replay water contact');
  if (frame.roadSignals !== undefined) {
    if (!frame.roadScenes || !Array.isArray(frame.roadSignals) || frame.roadSignals.length > 128) throw new Error('Invalid replay road signals');
    const signals = new Set<string>();
    for (const signal of frame.roadSignals) {
      if (!recordObject(signal) || !identifier(signal.id) || signals.has(signal.id) || typeof signal.ours !== 'boolean' ||
        typeof signal.theirs !== 'boolean' || (signal.ours && signal.theirs)) throw new Error('Invalid replay road signals');
      signals.add(signal.id);
    }
  }
  if (frame.strip !== undefined && (!recordObject(frame.strip) || !(['x', 'y', 'z', 'heading'] as const).every(key => within(frame.strip![key], -REPLAY_NUMERIC_LIMITS.positionM, REPLAY_NUMERIC_LIMITS.positionM)))) throw new Error('Invalid replay spike strip');
  if (!Array.isArray(frame.vehicles) || frame.vehicles.length > 128 || !Array.isArray(frame.events) || frame.events.length > 64 || !recordObject(frame.weather)) throw new Error('Invalid replay scene');
  for (const event of frame.events) if (typeof event !== 'string' || event.length > 1000) throw new Error('Invalid replay event');
  for (const kind of [frame.weather.kind, frame.weather.target]) if (!['clear', 'rain', 'fog', 'snow'].includes(kind)) throw new Error('Invalid replay weather');
  for (const value of [frame.weather.intensity, frame.weather.wetness, frame.weather.fog]) if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid replay weather intensity');
  if (!within(frame.weather.temperatureC, REPLAY_NUMERIC_LIMITS.ambientTemperatureMinC, REPLAY_NUMERIC_LIMITS.ambientTemperatureMaxC)) throw new Error('Invalid replay weather temperature');
  if (!within(frame.weather.windMps, 0, REPLAY_NUMERIC_LIMITS.windMps)) throw new Error('Invalid replay wind speed');
  // The weather scheduler can place its next change up to 900 seconds ahead.
  if (!within(frame.weather.nextChangeS, 0, REPLAY_NUMERIC_LIMITS.timeS + 900)) throw new Error('Invalid replay weather time');
  if (!Number.isInteger(frame.weather.rng) || !within(frame.weather.rng, 0, 0xffffffff)) throw new Error('Invalid replay weather random seed');
  const ids = new Set<string>();
  let crewActors=0;
  for (const vehicle of frame.vehicles) {
    if (!recordObject(vehicle) || !identifier(vehicle.id) || !identifier(vehicle.carId) || ids.has(vehicle.id)) throw new Error('Replay contains invalid or duplicate vehicle identities');
    ids.add(vehicle.id);
    for(const n of [vehicle.rearOpen,vehicle.loading,vehicle.doorAngle])if(n!==undefined&&!within(n,0,1))throw new Error('Invalid recovery pose');
    if(vehicle.outside!==undefined&&typeof vehicle.outside!=='boolean')throw new Error('Invalid seated state');
    if(!validTrailerPoses(vehicle.trailerPoses,vehicle.carId)||!validHitches(vehicle.hitches))throw new Error("Invalid replay articulation");
    try { getVehicleDefinition(vehicle.carId); } catch { throw new Error(`Unsupported replay vehicle model "${vehicle.carId}"`); }
    for (const key of ['x', 'y', 'z', 'heading', 'speedMps', 'steer', 'wheelAngle', 'damage'] as const) if (!Number.isFinite(vehicle[key])) throw new Error(`Invalid replay vehicle ${key}`);
    if (vehicle.damage < 0 || vehicle.damage > 1 || Math.abs(vehicle.speedMps) > REPLAY_NUMERIC_LIMITS.speedMps || [vehicle.x, vehicle.y, vehicle.z].some(n => Math.abs(n) > REPLAY_NUMERIC_LIMITS.positionM)) throw new Error('Invalid replay vehicle bounds');
    if (Math.abs(vehicle.heading) > REPLAY_NUMERIC_LIMITS.angleRad) throw new Error('Invalid replay vehicle heading');
    if (Math.abs(vehicle.steer) > REPLAY_NUMERIC_LIMITS.steeringRad) throw new Error('Invalid replay vehicle steer');
    if (Math.abs(vehicle.wheelAngle) > REPLAY_NUMERIC_LIMITS.angleRad) throw new Error('Invalid replay vehicle wheel angle');
    if (vehicle.rotation !== undefined && (!recordObject(vehicle.rotation) || ![vehicle.rotation.x, vehicle.rotation.y, vehicle.rotation.z, vehicle.rotation.w].every(Number.isFinite) || Math.abs(Math.hypot(vehicle.rotation.x, vehicle.rotation.y, vehicle.rotation.z, vehicle.rotation.w) - 1) > .01)) throw new Error('Invalid replay rotation');
    if (vehicle.velocity !== undefined && (!recordObject(vehicle.velocity) || (![vehicle.velocity.x,vehicle.velocity.y,vehicle.velocity.z].every(Number.isFinite) || Math.hypot(vehicle.velocity.x,vehicle.velocity.y,vehicle.velocity.z) > 350))) throw new Error('Invalid replay velocity');
    if (vehicle.sound !== undefined) {
      const sound=vehicle.sound;
      if (!recordObject(sound)) throw new Error('Invalid replay sound telemetry');
      if (![sound.rpm,sound.load,sound.gear,sound.slip,sound.turbo].every(Number.isFinite) || sound.rpm<0 || sound.rpm>50000 || sound.load<0 || sound.load>1 || !Number.isInteger(sound.gear) || sound.gear<0 || sound.gear>20 || Math.abs(sound.slip)>10 || sound.turbo<0 || sound.turbo>1 || typeof sound.nitro!=='boolean') throw new Error('Invalid replay sound telemetry');
    }
    if (vehicle.paint !== undefined && (typeof vehicle.paint !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(vehicle.paint))) throw new Error('Invalid replay paint');
    if (!validReplayCrew(vehicle.crewVisual)||vehicle.crewVisual&&(vehicle.id==='player'||++crewActors>MAX_REPLAY_CREW_ACTORS)) throw new Error('Invalid replay crew presentation');
    if (!validReplayWheelSound(vehicle.wheelSound)) throw new Error('Invalid replay wheel sound');
    if (!validRecordedRoadFilm(vehicle.film)) throw new Error('Invalid replay road film');
    if (vehicle.presentation !== undefined) validatePresentation(vehicle.presentation, vehicle);
    if (vehicle.destroyed !== undefined && typeof vehicle.destroyed !== 'boolean') throw new Error('Invalid replay wreck state');
    if (vehicle.braking !== undefined && typeof vehicle.braking !== 'boolean') throw new Error('Invalid replay brake lights');
    if (vehicle.indicator !== undefined && vehicle.indicator !== 'left' && vehicle.indicator !== 'right') throw new Error('Invalid replay indicator');
    if (vehicle.hazards !== undefined && typeof vehicle.hazards !== 'boolean') throw new Error('Invalid replay hazard lights');
    if (vehicle.hurt !== undefined) validateDamage(vehicle.hurt, vehicle);
    if (vehicle.actorKind !== undefined && !['civilian','police'].includes(vehicle.actorKind)) throw new Error('Invalid replay actor kind');
    if (vehicle.speedObserverS !== undefined && (vehicle.id==='player'||vehicle.actorKind!=='police'||getVehicleDefinition(vehicle.carId).emergencyRole!=='police'||!within(vehicle.speedObserverS,0,2))) throw new Error('Invalid replay speed observer');
    if (vehicle.model !== undefined && !isActorModel(vehicle.model)) throw new Error('Invalid replay actor model');
    if (vehicle.siren !== undefined && typeof vehicle.siren !== 'boolean') throw new Error('Invalid replay siren state');
    if ((vehicle.emergencyLights !== undefined && typeof vehicle.emergencyLights !== 'boolean') || (vehicle.lightPhaseS !== undefined && (!Number.isFinite(vehicle.lightPhaseS) || vehicle.lightPhaseS < 0 || vehicle.lightPhaseS > 1))) throw new Error('Invalid replay emergency lights');
    if (vehicle.recovery !== undefined) {
      const cue=vehicle.recovery;
      if (vehicle.id==='player'||!recordObject(cue)||
        (cue.cones!==undefined&&cue.cones!==true)||
        (cue.screenFraction!==undefined&&!within(cue.screenFraction,0,1))||
        (cue.anchorOffset!==undefined&&(!recordObject(cue.anchorOffset)||!([cue.anchorOffset.x,cue.anchorOffset.z].every(n=>within(n,-REPLAY_NUMERIC_LIMITS.positionM,REPLAY_NUMERIC_LIMITS.positionM)))))||
        (cue.hookedTo!==undefined&&(!identifier(cue.hookedTo)||cue.hookedTo===vehicle.id||cue.hookedTo==='player'||!frame.vehicles.some(v=>v?.id===cue.hookedTo)))||
        (cue.cones===undefined&&cue.screenFraction===undefined&&cue.anchorOffset===undefined&&cue.hookedTo===undefined)) throw new Error('Invalid replay recovery equipment');
    }
    if (vehicle.wheels !== undefined) {
      if (!recordObject(vehicle.wheels)) throw new Error('Invalid replay wheels');
      for (const [key, wheel] of Object.entries(vehicle.wheels)) {
        if (!['frontLeft', 'frontRight', 'rearLeft', 'rearRight'].includes(key) || !recordObject(wheel) || ![wheel.angleRad, wheel.compressionM, wheel.angularSpeedRad].every(Number.isFinite) || wheel.compressionM < 0 || wheel.compressionM > 2) throw new Error('Invalid replay wheel suspension');
        if (Math.abs(wheel.angleRad) > REPLAY_NUMERIC_LIMITS.angleRad || Math.abs(wheel.angularSpeedRad) > REPLAY_NUMERIC_LIMITS.wheelSpeedRadS) throw new Error('Invalid replay wheel motion');
      }
    }

  }
  if (frame.aircraft !== undefined) {
    if (!Array.isArray(frame.aircraft) || frame.aircraft.length > 4) throw new Error('Invalid replay aircraft budget');
    for (const aircraft of frame.aircraft) {
      if (!recordObject(aircraft) || !identifier(aircraft.id) || ids.has(aircraft.id)) throw new Error('Invalid replay aircraft identity');
      ids.add(aircraft.id);
      if (!recordObject(aircraft.position) || !recordObject(aircraft.velocity) || ![aircraft.position.x,aircraft.position.y,aircraft.position.z,aircraft.velocity.x,aircraft.velocity.y,aircraft.velocity.z,aircraft.heading,aircraft.bankRad,aircraft.rotorAngleRad,aircraft.rotorSpeedRadS].every(Number.isFinite)) throw new Error('Invalid replay aircraft pose');
      if ([aircraft.position.x,aircraft.position.y,aircraft.position.z].some(value=>Math.abs(value)>REPLAY_NUMERIC_LIMITS.positionM) || Math.hypot(aircraft.velocity.x,aircraft.velocity.z)>HELICOPTER_LIMITS.speedMps+5 || Math.abs(aircraft.velocity.y)>HELICOPTER_LIMITS.climbMps+1 || Math.abs(aircraft.bankRad)>1 || aircraft.rotorSpeedRadS<0 || aircraft.rotorSpeedRadS>50) throw new Error('Invalid replay aircraft bounds');
      if (Math.abs(aircraft.heading) > REPLAY_NUMERIC_LIMITS.angleRad) throw new Error('Invalid replay aircraft heading');
      if (Math.abs(aircraft.rotorAngleRad) > REPLAY_NUMERIC_LIMITS.angleRad) throw new Error('Invalid replay aircraft rotor angle');
      if (!['arriving','tracking','departing','disabled'].includes(aircraft.phase) || typeof aircraft.searchlight!=='boolean' || typeof aircraft.lineOfSight!=='boolean') throw new Error('Invalid replay aircraft state');
    }
  }
}
function validateDamage(d: DamageState, vehicle: ReplayVehicle): void {
  if (!recordObject(d) || !recordObject(d.wheels)) throw new Error('Invalid replay component damage');
  for (const value of [d.body, d.structure, d.powertrain, d.cooling, d.brakes, d.aero, d.suspension, ...(['frontLeft', 'frontRight', 'rearLeft', 'rearRight'] as const).map(key => d.wheels[key])]) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid replay component damage');
  }
  if(!validFlats(d))throw new Error("Invalid replay punctures");
  if(d.loose!==undefined){
    if(!Array.isArray(d.loose)||d.loose.length!==42||!d.loose.every(Number.isFinite))throw new Error("Invalid loose part poses");
    // Rapier supplies six world positions and unit quaternions. A zero turn
    // is the dormant slot: accepting enormous finite numbers or a non-unit
    // active turn can overflow the renderer's float32 world matrices.
    for(let k=0;k<42;k+=7){
      const a=d.loose,n=Math.hypot(a[k+3],a[k+4],a[k+5],a[k+6]);
      for(let i=0;i<3;i++)if(!within(a[k+i],-REPLAY_NUMERIC_LIMITS.positionM,REPLAY_NUMERIC_LIMITS.positionM))throw new Error("Invalid loose part poses");
      if(n!==0&&Math.abs(n-1)>.01)throw new Error("Invalid loose part poses");
    }
  }
  if(d.dents!==undefined&&(!Array.isArray(d.dents)||d.dents.length!==46||!d.dents.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))throw new Error("Invalid replay contact grid");
  if (vehicle.damage !== d.body) throw new Error('Conflicting replay body damage');
}
function validatePresentation(p: ReplayVehiclePresentation, vehicle: ReplayVehicle): void {
  if(!p||!validCollapse(p.collapse)||p.impactClock!==undefined&&!Number.isFinite(p.impactClock))throw new Error('Invalid replay crush zones');
  if (!recordObject(p) || !recordObject(p.cosmetics) || !recordObject(p.damage) || !recordObject(p.damage.wheels) || !recordObject(p.service)) throw new Error('Invalid replay vehicle presentation');
  if ([p.cruiseActive, p.limiterEnabled].some(value => value !== undefined && typeof value !== 'boolean')) throw new Error('Invalid replay driving-assist indicators');
  const color = (value: unknown) => typeof value === 'string' && /^#[a-fA-F0-9]{6}$/.test(value);
  if (!color(p.cosmetics.paint) || !color(p.cosmetics.wheelColor) || !Number.isFinite(p.cosmetics.metallic) || p.cosmetics.metallic < 0 || p.cosmetics.metallic > 1 || typeof p.cosmetics.stripe !== 'boolean') throw new Error('Invalid replay cosmetics');
  if (vehicle.paint !== undefined && vehicle.paint !== p.cosmetics.paint) throw new Error('Conflicting replay paint');
  validateDamage(p.damage, vehicle);
  if (!Number.isFinite(p.accelerationMps2) || Math.abs(p.accelerationMps2) > 1000 || [p.fuelL, p.batteryKwh].some(value => !within(value, 0, REPLAY_NUMERIC_LIMITS.resourceAmount)) || !Number.isFinite(p.nitro) || p.nitro < 0 || p.nitro > 100 || [p.temperatureC, p.brakeTemperatureC].some(value => !Number.isFinite(value) || value < -273.15 || value > 3000)) throw new Error('Invalid replay resources or temperatures');
  const service = p.service;
  if (!['idle', 'requested', 'approaching', 'connecting', 'transferring', 'complete', 'cancelled'].includes(service.phase) || !['mobile', 'stationary'].includes(service.mode) || !['fuel', 'electric'].includes(service.resource) || typeof service.reason !== 'string' || service.reason.length > 500) throw new Error('Invalid replay service presentation');
  if ([service.phaseTimeS, service.cooldownS].some(value => !within(value, 0, REPLAY_NUMERIC_LIMITS.timeS))) throw new Error('Invalid replay service time');
  if ([service.deliveredL, service.deliveredKwh].some(value => !within(value, 0, REPLAY_NUMERIC_LIMITS.resourceAmount))) throw new Error('Invalid replay service resource amount');
}
/** Validate an already-detached recording without another clone/parse.
 * Historical geometry may rotate valid input into an invalid component. */
export function validateReplayData(data:ReplayData,datasetId:string,routeHash:string,checkSize=true):void{
  if(checkSize&&new TextEncoder().encode(JSON.stringify(data)).byteLength>MAX_REPLAY_BYTES)throw new Error('Replay exceeds supported storage size');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid replay document');
  // Each frame retains the save codec's 100k-node/48-level JSON safety limits.
  // Applying its 100k-node cap to the entire ring rejected valid recorder output
  // well below 8MiB. Validate the bounded envelope separately, then each frame.
  const envelope = { ...data } as Partial<ReplayData>; delete envelope.frames; assertJsonValue(envelope);
  if (data.version !== 1) throw new Error('Unsupported replay version');
  if (!validRoadGeometryVersion(data.canyonVersion)) throw new Error('Unsupported replay road geometry version');
  if(!validSourceRevision(data.sourceRevision))throw new Error('Invalid source revision');
  if(!validGeometrySupportHash(data.tankHillSupportSha256))throw new Error('Invalid Tank Hill support receipt');
  if (!identifier(data.datasetId) || !identifier(data.routeHash) || data.datasetId !== datasetId || data.routeHash !== routeHash) throw new Error('Replay belongs to a different world dataset');
  if (!Number.isInteger(data.capacity) || data.capacity < 2 || data.capacity > MAX_REPLAY_FRAMES || !Number.isFinite(data.sampleHz) || data.sampleHz < 1 || data.sampleHz > 30 || !Array.isArray(data.frames) || data.frames.length > data.capacity) throw new Error('Invalid replay bounds');
  let previous = -1;
  const identities = new Map<string, string>();
  for (const [index, frame] of data.frames.entries()) {
    try { validateFrame(frame); }
    catch (error) { throw new Error(`Replay frame ${index + 1}: ${error instanceof Error ? error.message : 'Invalid recorded scene'}`, { cause: error }); }
    if (frame.timeS <= previous) throw new Error('Replay frames are not in increasing time order');
    if(!validReplayImpacts(frame.impacts,frame.timeS,previous))throw new Error('Invalid replay impact times');
    for (const [id, model] of sceneIdentities(frame)) {
      if (identities.has(id) && identities.get(id) !== model) throw new Error(`Replay identity "${id}" changes model`);
      identities.set(id, model);
    }
    previous = frame.timeS;
  }
}
export function importReplay(text:string,datasetId:string,routeHash:string):ReplayData{
  if(new TextEncoder().encode(text).byteLength>MAX_REPLAY_BYTES)throw new Error('Replay exceeds supported storage size');
  const data=JSON.parse(text) as ReplayData;validateReplayData(data,datasetId,routeHash,false);return structuredClone(data);
}
function lerp(a: number, b: number, t: number): number { return a * (1 - t) + b * t; }
function lerpAngle(a: number, b: number, t: number): number {
  const from = Math.atan2(Math.sin(a), Math.cos(a)), to = Math.atan2(Math.sin(b), Math.cos(b));
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from)); return a + delta * t;
}
/** The refuelling truck keeps pace with its car between recorded frames too, or its arm would jump in and out of the filler. */
function sampleTruck(service: ServiceState, next: ServiceState, t: number, seconds: number): void {
  const a = service.truck, b = next.truck, speed = a?.speedMps ?? 0;
  if (!validSupportTruck(a)) { delete service.truck; return; }
  if (!validSupportTruck(b) || a.side !== b.side || Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 20) return;
  for (const key of ['gapM', 'speedMps', 'lateralM', 'x', 'y', 'z', 'boom'] as const) a[key] = lerp(a[key], b[key], t);
  a.heading = lerpAngle(a.heading, b.heading, t);
  if (a.rolledM !== undefined && b.rolledM !== undefined) {
    const around = 2 * Math.PI * SUPPORT_TRUCK.wheelRadiusM, raw = b.rolledM - a.rolledM, turns = Math.round(((speed + b.speedMps) / 2 * seconds - raw) / around);
    a.rolledM = (a.rolledM + (raw + turns * around) * t) % around;
  }
  if (a.wheels && b.wheels) a.wheels = a.wheels.map((value, i) => lerp(value, b.wheels![i]!, t));
  if (a.rotation && b.rotation) a.rotation = lerpRotation(a.rotation, b.rotation, t);
}
type Rotation = NonNullable<ReplayVehicle['rotation']>;
function lerpRotation(a: Rotation, b: Rotation, t: number): Rotation {
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const x = lerp(a.x, b.x * sign, t), y = lerp(a.y, b.y * sign, t), z = lerp(a.z, b.z * sign, t), w = lerp(a.w, b.w * sign, t), norm = Math.hypot(x, y, z, w);
  return { x: x / norm, y: y / norm, z: z / norm, w: w / norm };
}
/** The physics engine records detached wheels and panels as world positions
 * and unit turns. Smooth only a part present on both sides of the sample;
 * attachment/release/repair and legacy omissions remain discrete. */
function sampleLooseParts(a:DamageState|undefined,b:DamageState|undefined,t:number):void{
 const from=a?.loose,to=b?.loose;if(!from||!to||t<=0)return;
 for(let k=0;k<42;k+=7){
  const na=Math.hypot(from[k+3],from[k+4],from[k+5],from[k+6]),nb=Math.hypot(to[k+3],to[k+4],to[k+5],to[k+6]);
  if(na<=.5||nb<=.5||na>1.5||nb>1.5)continue;
  const bound=REPLAY_NUMERIC_LIMITS.positionM;let valid=true;
  for(let i=0;i<3;i++)if(!within(from[k+i],-bound,bound)||!within(to[k+i],-bound,bound)){valid=false;break;}
  if(!valid)continue;
  for(let i=0;i<3;i++)from[k+i]=lerp(from[k+i],to[k+i],t);
  const q=lerpRotation({x:from[k+3],y:from[k+4],z:from[k+5],w:from[k+6]},{x:to[k+3],y:to[k+4],z:to[k+5],w:to[k+6]},t);from[k+3]=q.x;from[k+4]=q.y;from[k+5]=q.z;from[k+6]=q.w;
 }
}
/** Trailer centres, rotations, velocities and suspension are captured in the
 * tractor's local frame. Smooth the same units only; legacy records without
 * physical trailer poses retain their existing steering-based approximation. */
function sampleArticulation(vehicle: ReplayVehicle, target: ReplayVehicle, t:number):void{
  const h=vehicle.hitches, nextH=target.hitches;
  if(h&&nextH&&h.length===nextH.length)for(let i=0;i<h.length;i++)h[i]=i%2?lerp(h[i],nextH[i],t):lerpAngle(h[i],nextH[i],t);
  const a=vehicle.trailerPoses,b=target.trailerPoses;
  if(!a||!b||a.length!==b.length)return;
  for(let k=0;k<a.length;k+=17){
    const q=lerpRotation({x:a[k+3],y:a[k+4],z:a[k+5],w:a[k+6]},{x:b[k+3],y:b[k+4],z:b[k+5],w:b[k+6]},t);
    for(let i=0;i<17;i++)if(i<3||i>6)a[k+i]=lerp(a[k+i],b[k+i],t);
    a[k+3]=q.x;a[k+4]=q.y;a[k+5]=q.z;a[k+6]=q.w;
  }
}
/** Find sparse cues in the newly displayed interval. A cue can belong to
 * the frame after its time; no global scanning, state mutation or inference
 * from damage. Seeking (including backwards) never crosses an event. */
export function replayImpactsBetween(data:ReplayData,from:number,to:number):ReplayImpact[]{
  if(!(Number.isFinite(from)&&Number.isFinite(to)&&to>from))return [];
  const frames=data.frames,result:ReplayImpact[]=[];
  if(!frames.length)return result;
  from=Math.max(from,frames[0]!.timeS);to=Math.min(to,frames.at(-1)!.timeS);
  if(to<=from)return result;
  let low=0,high=frames.length;
  while(low<high){const mid=(low+high)>>1;if(frames[mid]!.timeS<=from)low=mid+1;else high=mid;}
  for(let i=low;i<frames.length;i++){
    const frame=frames[i]!;
    for(const impact of frame.impacts??[])if(impact.timeS>from&&impact.timeS<=to)result.push({...impact});
    if(frame.timeS>=to)break;
  }
  return result;
}
/** Playback consumes recorder/import-validated data, produces detached render
 * data, and never accepts a live CampaignState. */
export function sampleReplay(data: ReplayData, timeS: number): ReplayFrame | null {
  if (!Number.isFinite(timeS)) throw new Error('Replay cursor must be finite');
  const frames = data.frames;
  if (!frames.length) return null;
  if (timeS <= frames[0]!.timeS) return structuredClone(frames[0]!);
  if(timeS>=frames[frames.length-1]!.timeS){
    const last=structuredClone(frames[frames.length-1]!);
    for(let i=frames.length-2;!last.surroundings&&i>=0;i--){const stored=frames[i]!.surroundings;if(stored)last.surroundings=structuredClone(stored);}
    return last;
  }
  let low = 0; let high = frames.length - 1;
  while (high - low > 1) { const mid = (low + high) >> 1; if (frames[mid]!.timeS <= timeS) low = mid; else high = mid; }
  const a = frames[low]!; const b = frames[high]!; const t = (timeS - a.timeS) / (b.timeS - a.timeS);
  const frame = structuredClone(a);
  // Recorded only when something broke, so it holds until the next.
  for(let i=low-1;!frame.surroundings&&i>=0;i--){const stored=frames[i]!.surroundings;if(stored)frame.surroundings=structuredClone(stored);}
  frame.timeS = timeS; frame.worldUtcMs = lerp(a.worldUtcMs, b.worldUtcMs, t); frame.progressM = lerp(a.progressM, b.progressM, t);
  // A sun that moves on is drawn between frames; one that was set to another time in the pause menu jumps, as it did then.
  if (a.skyUtcMs !== undefined && b.skyUtcMs !== undefined && Math.abs(b.skyUtcMs - a.skyUtcMs) < 600000) frame.skyUtcMs = lerp(a.skyUtcMs, b.skyUtcMs, t);
  if (a.pursuitHeat !== undefined && b.pursuitHeat !== undefined) frame.pursuitHeat=lerp(a.pursuitHeat,b.pursuitHeat,t);
  if(frame.cargo&&frame.cargo.length===b.cargo?.length)for(let i=0;i<frame.cargo.length;i++){
    const p=frame.cargo[i],q=b.cargo[i];
    if(p.kind!==q.kind||Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)>30)continue;
    p.x=lerp(p.x,q.x,t);p.y=lerp(p.y,q.y,t);p.z=lerp(p.z,q.z,t);
    p.q=lerpRotation(p.q,q.q,t);
  }
  const lookup = new Map(b.vehicles.map(v => [v.id, v]));
  for (const vehicle of frame.vehicles) {
    const target = lookup.get(vehicle.id); if (!target) continue;
    vehicle.x = lerp(vehicle.x, target.x, t); vehicle.y = lerp(vehicle.y, target.y, t); vehicle.z = lerp(vehicle.z, target.z, t);
    vehicle.heading = lerpAngle(vehicle.heading, target.heading, t); vehicle.speedMps = lerp(vehicle.speedMps, target.speedMps, t);
    vehicle.steer = lerp(vehicle.steer, target.steer, t);
    // A car recorded without its wheels: they roll as far as its speed says, which is more than half a turn between two frames.
    const spun = target.wheelAngle - vehicle.wheelAngle, rolled = vehicle.speedMps * (b.timeS - a.timeS) / getVehicleDefinition(vehicle.carId).wheelRadiusM;
    vehicle.wheelAngle = vehicle.wheels ? lerpAngle(vehicle.wheelAngle, target.wheelAngle, t) : vehicle.wheelAngle + (spun + Math.round((rolled - spun) / (2 * Math.PI)) * 2 * Math.PI) * t;
    if (vehicle.velocity && target.velocity) for (const key of ['x','y','z'] as const) vehicle.velocity[key]=lerp(vehicle.velocity[key],target.velocity[key],t);
    if (vehicle.sound && target.sound) for (const key of ['rpm','load','slip','turbo'] as const) vehicle.sound[key]=lerp(vehicle.sound[key],target.sound[key],t);
    // The actor advances its beacon phase in simulation time modulo one second.
    // Only interpolate when both recorded endpoints confirm that clock moved; a
    // held or discontinuous phase remains held, including legacy omissions.
    if(t>0&&vehicle.lightPhaseS!==undefined&&target.lightPhaseS!==undefined){
      const duration=b.timeS-a.timeS,raw=target.lightPhaseS-vehicle.lightPhaseS,delta=raw+Math.round(duration-raw);
      if(delta>=0&&Math.abs(delta-duration)<=.0003)vehicle.lightPhaseS=(vehicle.lightPhaseS+delta*t)%1;
    }
    if(vehicle.speedObserverS!==undefined)vehicle.speedObserverS=lerp(vehicle.speedObserverS,target.speedObserverS??0,t);
    if(vehicle.recovery?.screenFraction!==undefined&&target.recovery?.screenFraction!==undefined)vehicle.recovery.screenFraction=lerp(vehicle.recovery.screenFraction,target.recovery.screenFraction,t);
    if(vehicle.recovery?.anchorOffset&&target.recovery?.anchorOffset)for(const key of ['x','z'] as const)vehicle.recovery.anchorOffset[key]=lerp(vehicle.recovery.anchorOffset[key],target.recovery.anchorOffset[key],t);
    // Brief recordings omit closed doors. Their renderer also treats absence
    // as zero, so smooth through those zero endpoints, not a 10Hz door snap.
    for(const key of ['rearOpen','doorAngle'] as const){
      const from=vehicle[key],to=target[key];
      if(from!==undefined||to!==undefined&&t>0)vehicle[key]=lerp(from??0,to??0,t);
    }
    // An empty flatbed omits its zero loading progress; once loading begins,
    // follow its recorded tilt. A completed load can reset to absence without
    // reversing through a fake unloading animation.
    if(target.loading!==undefined&&(vehicle.loading!==undefined||t>0))vehicle.loading=lerp(vehicle.loading??0,target.loading,t);
    if (vehicle.presentation && target.presentation) {
      for (const key of ['accelerationMps2', 'fuelL', 'batteryKwh', 'nitro', 'temperatureC', 'brakeTemperatureC'] as const) vehicle.presentation[key] = lerp(vehicle.presentation[key], target.presentation[key], t);
      // Airbag inflation/sag and detached-part animation use the physical
      // clock, not the replay cursor itself. Interpolate only one unchanged
      // impact event, never across a repair, a new airbag or a clock reset.
      const p=vehicle.presentation,q=target.presentation;
      if(p.collapse&&q.collapse&&p.collapse.airbagS===q.collapse.airbagS&&p.impactClock!==undefined&&q.impactClock!==undefined&&q.impactClock>=p.impactClock)p.impactClock=lerp(p.impactClock,q.impactClock,t);
      if (vehicle.presentation.service.phase === target.presentation.service.phase) vehicle.presentation.service.phaseTimeS = lerp(vehicle.presentation.service.phaseTimeS, target.presentation.service.phaseTimeS, t);
      sampleTruck(vehicle.presentation.service, target.presentation.service, t, b.timeS - a.timeS);
    }
    sampleLooseParts(vehicle.presentation?.damage,target.presentation?.damage,t);
    sampleLooseParts(vehicle.hurt,target.hurt,t);
    // A washed/serviced car becomes clean at the recorded event, not before it.
    if (vehicle.film && target.film) for (const i of [0,1,2] as const) vehicle.film[i] = lerp(vehicle.film[i],target.film[i],t);
    if (vehicle.rotation && target.rotation) vehicle.rotation = lerpRotation(vehicle.rotation, target.rotation, t);
    sampleArticulation(vehicle,target,t);
    sampleWheelSound(vehicle.wheelSound,target.wheelSound,t);
    sampleReplayCrew(vehicle.crewVisual,target.crewVisual,t);
    if (vehicle.wheels && target.wheels) for (const key of Object.keys(vehicle.wheels) as WheelId[]) {
      const wa=vehicle.wheels[key],wb=target.wheels[key];if(!wa||!wb)continue;
      const rawDelta=wb.angleRad-wa.angleRad,expectedDelta=(wa.angularSpeedRad*.5+wb.angularSpeedRad*.5)*(b.timeS-a.timeS),turns=Math.round((expectedDelta-rawDelta)/(Math.PI*2));
      vehicle.wheels[key]={angleRad:wa.angleRad+(rawDelta+turns*Math.PI*2)*t,compressionM:lerp(wa.compressionM,wb.compressionM,t),angularSpeedRad:lerp(wa.angularSpeedRad,wb.angularSpeedRad,t)};
    }

  }
  const aircraftLookup = new Map((b.aircraft ?? []).map(aircraft=>[aircraft.id,aircraft]));
  for (const aircraft of frame.aircraft ?? []) {
    const target=aircraftLookup.get(aircraft.id);if(!target)continue;
    for (const key of ['x','y','z'] as const) { aircraft.position[key]=lerp(aircraft.position[key],target.position[key],t);aircraft.velocity[key]=lerp(aircraft.velocity[key],target.velocity[key],t); }
    aircraft.heading=lerpAngle(aircraft.heading,target.heading,t);aircraft.bankRad=lerp(aircraft.bankRad,target.bankRad,t);
    const raw=target.rotorAngleRad-aircraft.rotorAngleRad,expected=(aircraft.rotorSpeedRadS*.5+target.rotorSpeedRadS*.5)*(b.timeS-a.timeS),turns=Math.round((expected-raw)/(2*Math.PI));
    aircraft.rotorAngleRad+= (raw+turns*2*Math.PI)*t;aircraft.rotorSpeedRadS=lerp(aircraft.rotorSpeedRadS,target.rotorSpeedRadS,t);
  }
  return frame;
}
export function stepPlayback(playback: ReplayPlayback, data: ReplayData, dt: number): void {
  if (!Number.isFinite(dt) || dt < 0 || dt > 1 || !Number.isFinite(playback.speed) || !Number.isFinite(playback.timeS)) throw new Error('Invalid playback timestep or cursor');
  if (!playback.playing || !data.frames.length) return;
  const end = data.frames[data.frames.length - 1]!.timeS;
  playback.timeS = clamp(playback.timeS + dt * clamp(playback.speed, .25, 4), data.frames[0]!.timeS, end);
  if (playback.timeS >= end) playback.playing = false;
}
