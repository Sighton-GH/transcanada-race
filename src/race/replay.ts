import type { Vec3, WheelId, VehicleCosmetics, DamageState, ServiceState } from '../vehicles/types';
import type { WorldActorModel } from '../ai/world-actors';
import type { WeatherState } from './types';
import { assertJsonValue } from '../storage/save';
import { clamp } from './random';
export interface ReplayVehicleSound {
  rpm: number; load: number; gear: number; slip: number; turbo: number; nitro: boolean;
}
export interface ReplayVehiclePresentation {
  cosmetics: VehicleCosmetics; damage: DamageState; service: ServiceState;
  accelerationMps2: number; fuelL: number; batteryKwh: number; nitro: number;
  temperatureC: number; brakeTemperatureC: number;
}
/** x/y/z are stable world-frame metre doubles, never renderer-rebased floats. */
export interface ReplayVehicle {
  id: string; carId: string; x: number; y: number; z: number; heading: number;
  speedMps: number; steer: number; wheelAngle: number; damage: number;
  rotation?: { x: number; y: number; z: number; w: number };
  paint?: string;
  presentation?: ReplayVehiclePresentation;
  velocity?: Vec3; sound?: ReplayVehicleSound;
  actorKind?: 'civilian' | 'police'; model?: WorldActorModel; emergencyLights?: boolean; lightPhaseS?: number;
  wheels?: Partial<Record<WheelId, { angleRad: number; compressionM: number; angularSpeedRad: number }>>;
}
export interface ReplayAircraft {
  id: string; position: Vec3; velocity: Vec3; heading: number; bankRad: number; rotorAngleRad: number; rotorSpeedRadS: number;
  phase: 'arriving' | 'tracking' | 'departing' | 'disabled'; searchlight: boolean; lineOfSight: boolean;
}
export interface ReplayFrame {
  timeS: number; worldUtcMs: number; progressM: number; pursuitHeat?: number;
  season?: 'spring' | 'summer' | 'autumn' | 'winter';
  vehicles: ReplayVehicle[]; aircraft?: ReplayAircraft[]; weather: WeatherState; events: string[];
}
export interface ReplayData {
  version: 1; datasetId: string; routeHash: string; sampleHz: number;
  capacity: number; frames: ReplayFrame[];
}
export interface ReplayPlayback { timeS: number; playing: boolean; camera: 'chase' | 'cockpit' | 'free'; speed: number }
export const MAX_REPLAY_FRAMES = 1800;
export const MAX_REPLAY_BYTES = 8 * 1024 * 1024;
/** Bounded rolling scene snapshots; independent of all authoritative campaign objects. */
export class ReplayRecorder {
  private data: ReplayData;
  private nextSampleS = 0;
  private frameBytes: number[] = [];
  private bytes = 0;
  constructor(datasetId: string, routeHash: string, sampleHz = 10, capacity = MAX_REPLAY_FRAMES) {
    if (!datasetId || !routeHash || !Number.isFinite(sampleHz) || sampleHz < 1 || sampleHz > 30 || !Number.isSafeInteger(capacity) || capacity < 2 || capacity > MAX_REPLAY_FRAMES) throw new Error('Invalid replay configuration');
    this.data = { version: 1, datasetId, routeHash, sampleHz, capacity, frames: [] };
  }
  shouldRecord(timeS: number): boolean { return Number.isFinite(timeS) && timeS + 1e-9 >= this.nextSampleS && timeS > (this.data.frames.at(-1)?.timeS ?? -1); }
  record(frame: ReplayFrame): boolean {
    validateFrame(frame);
    const last = this.data.frames[this.data.frames.length - 1];
    if (last && frame.timeS < last.timeS) throw new Error('Replay time must be monotonic; start a new recorder after checkpoint restore');
    if (frame.timeS + 1e-9 < this.nextSampleS) return false;
    if (last && frame.timeS === last.timeS) return false;
    const detached = structuredClone(frame);
    const bytes = new TextEncoder().encode(JSON.stringify(detached)).byteLength + 1;
    if (bytes > MAX_REPLAY_BYTES - 2048) throw new Error('One replay frame exceeds the supported scene budget');
    this.data.frames.push(detached); this.frameBytes.push(bytes); this.bytes += bytes;
    while (this.data.frames.length > this.data.capacity || this.bytes > MAX_REPLAY_BYTES - 2048) {
      this.data.frames.shift(); this.bytes -= this.frameBytes.shift() ?? 0;
    }
    this.nextSampleS = frame.timeS + 1 / this.data.sampleHz;
    return true;
  }
  snapshot(): ReplayData { return structuredClone(this.data); }
  clear(): void { this.data.frames.length = 0; this.frameBytes.length = 0; this.bytes = 0; this.nextSampleS = 0; }
  export(): string {
    const text = JSON.stringify(this.data);
    if (new TextEncoder().encode(text).byteLength > MAX_REPLAY_BYTES) throw new Error('Replay exceeds supported storage size');
    return text;
  }
}
function validateFrame(value: unknown): asserts value is ReplayFrame {
  assertJsonValue(value);
  if (value === null || typeof value !== 'object') throw new Error('Invalid replay frame');
  const frame = value as ReplayFrame;
  if (!Number.isFinite(frame.timeS) || frame.timeS < 0 || !Number.isFinite(frame.worldUtcMs) || !Number.isFinite(frame.progressM)) throw new Error('Invalid replay time or position');
  if (frame.pursuitHeat !== undefined && (!Number.isFinite(frame.pursuitHeat) || frame.pursuitHeat < 0 || frame.pursuitHeat > 100)) throw new Error('Invalid replay pursuit intensity');
  if (frame.season !== undefined && !['spring', 'summer', 'autumn', 'winter'].includes(frame.season)) throw new Error('Invalid replay season');
  if (!Array.isArray(frame.vehicles) || frame.vehicles.length > 128 || !Array.isArray(frame.events) || frame.events.length > 64 || !frame.weather || typeof frame.weather !== 'object') throw new Error('Invalid replay scene');
  for (const event of frame.events) if (typeof event !== 'string' || event.length > 1000) throw new Error('Invalid replay event');
  for (const kind of [frame.weather.kind, frame.weather.target]) if (!['clear', 'rain', 'fog', 'snow'].includes(kind)) throw new Error('Invalid replay weather');
  for (const value of [frame.weather.intensity, frame.weather.wetness, frame.weather.fog]) if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid replay weather intensity');
  for (const value of [frame.weather.temperatureC, frame.weather.windMps, frame.weather.nextChangeS, frame.weather.rng]) if (!Number.isFinite(value)) throw new Error('Invalid replay weather state');
  const ids = new Set<string>();
  for (const vehicle of frame.vehicles) {
    if (typeof vehicle.id !== 'string' || !vehicle.id || typeof vehicle.carId !== 'string' || !vehicle.carId || vehicle.carId.length > 128 || vehicle.id.length > 128 || ids.has(vehicle.id)) throw new Error('Replay contains invalid or duplicate vehicle identities');
    ids.add(vehicle.id);
    for (const key of ['x', 'y', 'z', 'heading', 'speedMps', 'steer', 'wheelAngle', 'damage'] as const) if (!Number.isFinite(vehicle[key])) throw new Error(`Invalid replay vehicle ${key}`);
    if (vehicle.damage < 0 || vehicle.damage > 1 || Math.abs(vehicle.speedMps) > 300 || [vehicle.x, vehicle.y, vehicle.z].some(n => Math.abs(n) > 50_000_000)) throw new Error('Invalid replay vehicle bounds');
    if (vehicle.rotation && (![vehicle.rotation.x, vehicle.rotation.y, vehicle.rotation.z, vehicle.rotation.w].every(Number.isFinite) || Math.abs(Math.hypot(vehicle.rotation.x, vehicle.rotation.y, vehicle.rotation.z, vehicle.rotation.w) - 1) > .01)) throw new Error('Invalid replay rotation');
    if (vehicle.velocity !== undefined && (!vehicle.velocity || (![vehicle.velocity.x,vehicle.velocity.y,vehicle.velocity.z].every(Number.isFinite) || Math.hypot(vehicle.velocity.x,vehicle.velocity.y,vehicle.velocity.z) > 350))) throw new Error('Invalid replay velocity');
    if (vehicle.sound !== undefined) {
      const sound=vehicle.sound;
      if (!sound) throw new Error('Invalid replay sound telemetry');
      if (![sound.rpm,sound.load,sound.gear,sound.slip,sound.turbo].every(Number.isFinite) || sound.rpm<0 || sound.rpm>50000 || sound.load<0 || sound.load>1 || !Number.isInteger(sound.gear) || sound.gear<0 || sound.gear>20 || Math.abs(sound.slip)>10 || sound.turbo<0 || sound.turbo>1 || typeof sound.nitro!=='boolean') throw new Error('Invalid replay sound telemetry');
    }
    if (vehicle.paint !== undefined && !/^#[a-fA-F0-9]{6}$/.test(vehicle.paint)) throw new Error('Invalid replay paint');
    if (vehicle.presentation !== undefined) validatePresentation(vehicle.presentation, vehicle);
    if (vehicle.actorKind !== undefined && !['civilian','police'].includes(vehicle.actorKind)) throw new Error('Invalid replay actor kind');
    if (vehicle.model !== undefined && !['sedan','estate','van','truck','police-sedan','police-electric'].includes(vehicle.model)) throw new Error('Invalid replay actor model');
    if ((vehicle.emergencyLights !== undefined && typeof vehicle.emergencyLights !== 'boolean') || (vehicle.lightPhaseS !== undefined && (!Number.isFinite(vehicle.lightPhaseS) || vehicle.lightPhaseS < 0 || vehicle.lightPhaseS > 1))) throw new Error('Invalid replay emergency lights');
    if (vehicle.wheels) for (const [key, wheel] of Object.entries(vehicle.wheels)) if (!['frontLeft', 'frontRight', 'rearLeft', 'rearRight'].includes(key) || !wheel || ![wheel.angleRad, wheel.compressionM, wheel.angularSpeedRad].every(Number.isFinite) || wheel.compressionM < 0 || wheel.compressionM > 2) throw new Error('Invalid replay suspension');

  }
  if (frame.aircraft !== undefined) {
    if (!Array.isArray(frame.aircraft) || frame.aircraft.length > 4) throw new Error('Invalid replay aircraft budget');
    for (const aircraft of frame.aircraft) {
      if (!aircraft || typeof aircraft.id !== 'string' || !aircraft.id || aircraft.id.length > 128 || ids.has(aircraft.id)) throw new Error('Invalid replay aircraft identity');
      ids.add(aircraft.id);
      if (!aircraft.position || !aircraft.velocity || ![aircraft.position.x,aircraft.position.y,aircraft.position.z,aircraft.velocity.x,aircraft.velocity.y,aircraft.velocity.z,aircraft.heading,aircraft.bankRad,aircraft.rotorAngleRad,aircraft.rotorSpeedRadS].every(Number.isFinite)) throw new Error('Invalid replay aircraft pose');
      if (Object.values(aircraft.position).some(value=>Math.abs(value)>50_000_000) || Math.hypot(aircraft.velocity.x,aircraft.velocity.z)>60 || Math.abs(aircraft.velocity.y)>10 || Math.abs(aircraft.bankRad)>1 || aircraft.rotorSpeedRadS<0 || aircraft.rotorSpeedRadS>50) throw new Error('Invalid replay aircraft bounds');
      if (!['arriving','tracking','departing','disabled'].includes(aircraft.phase) || typeof aircraft.searchlight!=='boolean' || typeof aircraft.lineOfSight!=='boolean') throw new Error('Invalid replay aircraft state');
    }
  }
}
function validatePresentation(p: ReplayVehiclePresentation, vehicle: ReplayVehicle): void {
  if (!p || !p.cosmetics || !p.damage || !p.damage.wheels || !p.service) throw new Error('Invalid replay vehicle presentation');
  const color = (value: unknown) => typeof value === 'string' && /^#[a-fA-F0-9]{6}$/.test(value);
  if (!color(p.cosmetics.paint) || !color(p.cosmetics.wheelColor) || !Number.isFinite(p.cosmetics.metallic) || p.cosmetics.metallic < 0 || p.cosmetics.metallic > 1 || typeof p.cosmetics.stripe !== 'boolean') throw new Error('Invalid replay cosmetics');
  if (vehicle.paint !== undefined && vehicle.paint !== p.cosmetics.paint) throw new Error('Conflicting replay paint');
  for (const value of [p.damage.body, p.damage.structure, p.damage.powertrain, p.damage.cooling, p.damage.brakes, p.damage.aero, p.damage.suspension, ...(['frontLeft', 'frontRight', 'rearLeft', 'rearRight'] as const).map(key => p.damage.wheels[key])]) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid replay component damage');
  }
  if (vehicle.damage !== p.damage.body) throw new Error('Conflicting replay body damage');
  if (!Number.isFinite(p.accelerationMps2) || Math.abs(p.accelerationMps2) > 1000 || [p.fuelL, p.batteryKwh].some(value => !Number.isFinite(value) || value < 0 || value > 2000) || !Number.isFinite(p.nitro) || p.nitro < 0 || p.nitro > 100 || [p.temperatureC, p.brakeTemperatureC].some(value => !Number.isFinite(value) || value < -273.15 || value > 3000)) throw new Error('Invalid replay resources or temperatures');
  const service = p.service;
  if (!['idle', 'requested', 'approaching', 'connecting', 'transferring', 'complete', 'cancelled'].includes(service.phase) || !['mobile', 'stationary'].includes(service.mode) || !['fuel', 'electric'].includes(service.resource) || [service.phaseTimeS, service.deliveredL, service.deliveredKwh, service.cooldownS].some(value => !Number.isFinite(value) || value < 0) || typeof service.reason !== 'string' || service.reason.length > 500) throw new Error('Invalid replay service presentation');
}
export function importReplay(text: string, datasetId: string, routeHash: string): ReplayData {
  if (new TextEncoder().encode(text).byteLength > MAX_REPLAY_BYTES) throw new Error('Replay exceeds supported storage size');
  const data = JSON.parse(text) as ReplayData;
  assertJsonValue(data);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid replay document');
  if (data.version !== 1) throw new Error('Unsupported replay version');
  if (data.datasetId !== datasetId || data.routeHash !== routeHash) throw new Error('Replay belongs to a different world dataset');
  if (!Number.isInteger(data.capacity) || data.capacity < 2 || data.capacity > MAX_REPLAY_FRAMES || !Number.isFinite(data.sampleHz) || data.sampleHz < 1 || data.sampleHz > 30 || !Array.isArray(data.frames) || data.frames.length > data.capacity) throw new Error('Invalid replay bounds');
  let previous = -1;
  for (const frame of data.frames) {
    validateFrame(frame);
    if (frame.timeS <= previous) throw new Error('Replay frames are not in increasing time order');
    previous = frame.timeS;
  }
  return structuredClone(data);
}
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
function lerpAngle(a: number, b: number, t: number): number {
  const delta = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return a + delta * t;
}
/** Playback produces detached render data and never accepts a live CampaignState. */
export function sampleReplay(data: ReplayData, timeS: number): ReplayFrame | null {
  if (!Number.isFinite(timeS)) throw new Error('Replay cursor must be finite');
  const frames = data.frames;
  if (!frames.length) return null;
  if (timeS <= frames[0]!.timeS) return structuredClone(frames[0]!);
  if (timeS >= frames[frames.length - 1]!.timeS) return structuredClone(frames[frames.length - 1]!);
  let low = 0; let high = frames.length - 1;
  while (high - low > 1) { const mid = (low + high) >> 1; if (frames[mid]!.timeS <= timeS) low = mid; else high = mid; }
  const a = frames[low]!; const b = frames[high]!; const t = (timeS - a.timeS) / (b.timeS - a.timeS);
  const frame = structuredClone(a); frame.timeS = timeS; frame.worldUtcMs = lerp(a.worldUtcMs, b.worldUtcMs, t); frame.progressM = lerp(a.progressM, b.progressM, t);
  if (a.pursuitHeat !== undefined && b.pursuitHeat !== undefined) frame.pursuitHeat=lerp(a.pursuitHeat,b.pursuitHeat,t);
  const lookup = new Map(b.vehicles.map(v => [v.id, v]));
  for (const vehicle of frame.vehicles) {
    const target = lookup.get(vehicle.id); if (!target) continue;
    vehicle.x = lerp(vehicle.x, target.x, t); vehicle.y = lerp(vehicle.y, target.y, t); vehicle.z = lerp(vehicle.z, target.z, t);
    vehicle.heading = lerpAngle(vehicle.heading, target.heading, t); vehicle.speedMps = lerp(vehicle.speedMps, target.speedMps, t);
    vehicle.steer = lerp(vehicle.steer, target.steer, t); vehicle.wheelAngle = lerpAngle(vehicle.wheelAngle, target.wheelAngle, t);
    if (vehicle.velocity && target.velocity) for (const key of ['x','y','z'] as const) vehicle.velocity[key]=lerp(vehicle.velocity[key],target.velocity[key],t);
    if (vehicle.sound && target.sound) for (const key of ['rpm','load','slip','turbo'] as const) vehicle.sound[key]=lerp(vehicle.sound[key],target.sound[key],t);
    if (vehicle.presentation && target.presentation) {
      for (const key of ['accelerationMps2', 'fuelL', 'batteryKwh', 'nitro', 'temperatureC', 'brakeTemperatureC'] as const) vehicle.presentation[key] = lerp(vehicle.presentation[key], target.presentation[key], t);
      if (vehicle.presentation.service.phase === target.presentation.service.phase) vehicle.presentation.service.phaseTimeS = lerp(vehicle.presentation.service.phaseTimeS, target.presentation.service.phaseTimeS, t);
    }
    if (vehicle.rotation && target.rotation) {
      const qa=vehicle.rotation,qb=target.rotation,sign=qa.x*qb.x+qa.y*qb.y+qa.z*qb.z+qa.w*qb.w<0?-1:1;
      const rotation={x:lerp(qa.x,qb.x*sign,t),y:lerp(qa.y,qb.y*sign,t),z:lerp(qa.z,qb.z*sign,t),w:lerp(qa.w,qb.w*sign,t)},norm=Math.hypot(rotation.x,rotation.y,rotation.z,rotation.w);
      vehicle.rotation={x:rotation.x/norm,y:rotation.y/norm,z:rotation.z/norm,w:rotation.w/norm};
    }
    if (vehicle.wheels && target.wheels) for (const key of Object.keys(vehicle.wheels) as WheelId[]) {
      const wa=vehicle.wheels[key],wb=target.wheels[key];if(!wa||!wb)continue;
      const rawDelta=wb.angleRad-wa.angleRad,expectedDelta=(wa.angularSpeedRad+wb.angularSpeedRad)*.5*(b.timeS-a.timeS),turns=Math.round((expectedDelta-rawDelta)/(Math.PI*2));
      vehicle.wheels[key]={angleRad:wa.angleRad+(rawDelta+turns*Math.PI*2)*t,compressionM:lerp(wa.compressionM,wb.compressionM,t),angularSpeedRad:lerp(wa.angularSpeedRad,wb.angularSpeedRad,t)};
    }

  }
  const aircraftLookup = new Map((b.aircraft ?? []).map(aircraft=>[aircraft.id,aircraft]));
  for (const aircraft of frame.aircraft ?? []) {
    const target=aircraftLookup.get(aircraft.id);if(!target)continue;
    for (const key of ['x','y','z'] as const) { aircraft.position[key]=lerp(aircraft.position[key],target.position[key],t);aircraft.velocity[key]=lerp(aircraft.velocity[key],target.velocity[key],t); }
    aircraft.heading=lerpAngle(aircraft.heading,target.heading,t);aircraft.bankRad=lerp(aircraft.bankRad,target.bankRad,t);
    const raw=target.rotorAngleRad-aircraft.rotorAngleRad,expected=(aircraft.rotorSpeedRadS+target.rotorSpeedRadS)*.5*(b.timeS-a.timeS),turns=Math.round((expected-raw)/(2*Math.PI));
    aircraft.rotorAngleRad+= (raw+turns*2*Math.PI)*t;aircraft.rotorSpeedRadS=lerp(aircraft.rotorSpeedRadS,target.rotorSpeedRadS,t);
  }
  return frame;
}
export function stepPlayback(playback: ReplayPlayback, data: ReplayData, dt: number): void {
  if (!Number.isFinite(dt) || dt < 0 || dt > 1 || !Number.isFinite(playback.speed)) throw new Error('Invalid playback timestep');
  if (!playback.playing || !data.frames.length) return;
  const end = data.frames[data.frames.length - 1]!.timeS;
  playback.timeS = clamp(playback.timeS + dt * clamp(playback.speed, .25, 4), data.frames[0]!.timeS, end);
  if (playback.timeS >= end) playback.playing = false;
}
