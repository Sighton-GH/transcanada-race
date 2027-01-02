import { CIVILIAN_VARIANTS, models, type Variant } from '../vehicles/traffic-rigs';
import { hourShare } from './traffic-density';
import { assertStep, clamp, nextRandom } from '../race/random';
export interface TrafficLane {
  id: number; direction: 1 | -1; speedLimitMps: number; widthM: number;
  /** On a divided highway, a lane on the other direction's carriageway beyond the median barrier. */
  carriageway?: 'opposite';
}
export interface TrafficObstacle { progressM: number; lane: number; direction: 1 | -1; speedMps: number; lengthM: number }
export interface TrafficHistory { timeS: number; kind: 'spawn' | 'collision' | 'stopped' | 'retired'; progressM: number }
export interface TrafficAgent {
  id: string; kind: 'sedan' | 'estate' | 'van' | 'truck' | Variant;
  progressM: number; lane: number; direction: 1 | -1; speedMps: number; accelerationMps2: number;
  lengthM: number; widthM: number; heightM: number; massKg: number; colour: string;
  desiredSpeedMps: number; maxAccelerationMps2: number; comfortableBrakeMps2: number;
  brakeLights: boolean; indicator: 'none' | 'left' | 'right';
  fuelL: number; fuelUsedL: number; damage: number; distanceM: number; stoppedS: number;
  history: TrafficHistory[];
}
export interface TrafficState {
  schemaVersion: 1; rng: number; elapsedS: number; nextSpawnS: number; serial: number;
  density: number; maxAgents: number; agents: TrafficAgent[]; retired: number; rejectedSpawns: number;
  history: TrafficHistory[];
  /** Vehicles due to come into the area, built up from the road covered; one enters at 1. */
  owed?: number;
}
export interface TrafficEnvironment {
  playerProgressM: number; routeLengthM: number; availableLengthM: number;
  lanes?: readonly TrafficLane[]; region?: string; season?: string; snow?: boolean; hour?: number; grip?: number;
  visibleDistanceM?: number; obstacles?: readonly TrafficObstacle[];
  managedIds?: ReadonlySet<string>;
  /** The player's speed along the road, and vehicles per km each way here at midday (src/ai/traffic-density.ts). */
  playerSpeedMps?: number; perKm?: number;
  /** Vehicles the physics has room for besides the player's (31). */
  bodies?: number;
  /** Share of those that ordinary traffic may take (a light graphics level asks for fewer). */
  share?: number;
  /** Racers and police: nobody turns up right in front of one, nor beside it. Asked only when a vehicle is about to come in. */
  keepClearOf?: () => readonly { progressM: number; speedMps: number }[];
  stops?: ReadonlyArray<{ lane: number; progressM: number; active: boolean }>;
}
/** Engineering estimates for ordinary fictional civilian vehicles; no real model claims. */
const CLASSES = [
  { kind: 'sedan', lengthM: 4.6, widthM: 1.82, heightM: 1.45, massKg: 1500, acceleration: 2.2, tankL: 55 },
  { kind: 'estate', lengthM: 4.9, widthM: 1.88, heightM: 1.51, massKg: 1740, acceleration: 2, tankL: 60 },
  { kind: 'van', lengthM: 5.5, widthM: 2.03, heightM: 2.35, massKg: 2700, acceleration: 1.4, tankL: 80 },
  { kind: 'truck', lengthM: 12, widthM: 2.55, heightM: 3.8, massKg: 16000, acceleration: .65, tankL: 350 },
] as const;
const PALETTE = ['#d5d9d7', '#304656', '#806f63', '#657e79', '#202932', '#a13d38', '#c0b6a7'];
export const DEFAULT_TRAFFIC_LANES: readonly TrafficLane[] = [
  { id: 0, direction: 1, speedLimitMps: 27.777778, widthM: 3.6 },
  { id: 1, direction: -1, speedLimitMps: 27.777778, widthM: 3.6 },
];
/** Divided freeway: lanes 0 and 1 run with the player on this carriageway; lanes 2 and 3 are the
 * other direction's carriageway beyond the median barrier (slow lane first in each direction). */
export const DIVIDED_FREEWAY_LANES: readonly TrafficLane[] = [
  { id: 0, direction: 1, speedLimitMps: 25, widthM: 3.6 },
  { id: 1, direction: 1, speedLimitMps: 30.555556, widthM: 3.6 },
  { id: 2, direction: -1, speedLimitMps: 25, widthM: 3.6, carriageway: 'opposite' },
  { id: 3, direction: -1, speedLimitMps: 30.555556, widthM: 3.6, carriageway: 'opposite' },
];
/** True for a divided highway's lane graph: every lane on this carriageway runs with the player. */
/**
 * The lane of the player's direction its car is in, by the lane centres of our carriageway: the abstract traffic treats the
 * player as the lead vehicle in that lane, so a car in the passing lane brakes for a car standing there.
 */
export function laneAtLateral(lanes: readonly TrafficLane[], centresM: readonly number[], lateralM: number): number {
  const own = lanes.filter(lane => lane.direction === 1).sort((a, b) => a.id - b.id);
  if (own.length <= 1 || !centresM.length) return own[0]?.id ?? 0;
  const index = centresM.reduce((best, m, i) => Math.abs(m - lateralM) < Math.abs(centresM[best]! - lateralM) ? i : best, 0);
  return own[Math.min(own.length - 1, index)]!.id;
}
export function isDividedLaneGraph(lanes: readonly TrafficLane[] | undefined): boolean {
  return !!lanes?.length && lanes.every(lane => lane.direction === 1 || lane.carriageway === 'opposite');
}
export function createTraffic(seed: number, options: { density?: number; maxAgents?: number } = {}): TrafficState {
  const density = options.density ?? .45; const maxAgents = options.maxAgents ?? 64;
  if (!Number.isFinite(density) || density < 0 || density > 1 || !Number.isInteger(maxAgents) || maxAgents < 1 || maxAgents > 96) throw new Error('Invalid traffic budget');
  return { schemaVersion: 1, rng: (seed ^ 0x7f4a7c15) >>> 0, elapsedS: 0, nextSpawnS: 0, serial: 0, density, maxAgents, agents: [], retired: 0, rejectedSpawns: 0, history: [] };
}
function random(state: TrafficState): number { let value: number; [state.rng, value] = nextRandom(state.rng); return value; }
function history(state: TrafficState, item: TrafficHistory): void {
  state.history.push(item); if (state.history.length > 64) state.history.shift();
}
function recordRetirement(state: TrafficState, vehicle: TrafficAgent): void {
  state.retired++; history(state, { kind: 'retired', timeS: state.elapsedS, progressM: vehicle.progressM });
}
export function retireTrafficAgent(state: TrafficState, id: string): void {
  const index = state.agents.findIndex(vehicle => vehicle.id === id);
  if (index < 0) return;
  const [vehicle] = state.agents.splice(index, 1);
  recordRetirement(state, vehicle!);
}
function validateEnvironment(environment: TrafficEnvironment): void {
  if (![environment.playerProgressM, environment.routeLengthM, environment.availableLengthM].every(Number.isFinite) || environment.availableLengthM <= 0 || environment.availableLengthM > environment.routeLengthM) throw new Error('Invalid traffic route extent');
  const ids = new Set<number>();
  for (const lane of environment.lanes ?? DEFAULT_TRAFFIC_LANES) {
    if (!Number.isInteger(lane.id) || ids.has(lane.id) || ![1, -1].includes(lane.direction) || (lane.carriageway !== undefined && (lane.carriageway !== 'opposite' || lane.direction !== -1)) || !Number.isFinite(lane.speedLimitMps) || lane.speedLimitMps <= 0 || lane.speedLimitMps > 45 || !Number.isFinite(lane.widthM) || lane.widthM < 2.5 || lane.widthM > 5) throw new Error('Invalid civilian lane graph');
    ids.add(lane.id);
  }
}
/**
 * Highway mix (engineering estimate for the Trans-Canada corridor, not a count): mostly cars, a fifth heavy trucks.
 * Desired speeds: cars mostly a little over the posted limit (96-112%, as free-flowing highway traffic runs), vans
 * near it, trucks at 90-98% of the limit and never over 105 km/h (heavy trucks in BC are commonly governed near there).
 */
// Engineering estimates. Keep the original daytime split outside mountain legs.
export function freightShare({region, hour = 12}: Pick<TrafficEnvironment,'region'|'hour'>): number {
  return .2 + (/mountains/i.test(region ?? '') ? .1 : 0) + (hour >= 22 || hour < 6 ? .12 : 0);
}
const freight=(k:TrafficAgent['kind'])=>k==='truck'||k==='semi'||k==='logs'||k==='btrain'||k==='plough';
const tow=(k:TrafficAgent['kind'])=>k==='boat'||k==='trailer';
const variants = Object.fromEntries((Object.keys(models) as Variant[]).map(kind=>{
  const d=CIVILIAN_VARIANTS.find(def=>def.id===models[kind])!;
  return [kind,{kind,lengthM:d.lengthM,widthM:d.widthM,heightM:d.heightM,massKg:d.massKg,acceleration:kind==='bike'?2.4:tow(kind)?1.2:.58,tankL:d.fuelCapacityL}];
})) as Record<Variant,{kind:Variant;lengthM:number;widthM:number;heightM:number;massKg:number;acceleration:number;tankL:number}>;
/** Split the existing random draw, preserving the saved RNG stream. */
export function civilianVariant(index:number, fraction:number, env:TrafficEnvironment):Variant|undefined {
  if(!env.season)return;
  if(index===3){
    if(env.snow && fraction<.16)return 'plough';
    if(fraction<.32)return 'semi';
    if(fraction<.43)return 'logs';
    if(fraction<.55)return 'btrain';
  }
  if(env.snow||env.season==='winter')return;
  if(index===0 && fraction<(env.season==='summer'?.084:.042))return 'bike';
  if(index===2 && fraction<(env.season==='summer'?.34:.12))return fraction<(env.season==='summer'?.13:.04)?'boat':'trailer';
  return;
}
const TRUCK_MAX_MPS = 105 / 3.6;
export function desiredTrafficSpeedMps(kind: TrafficAgent['kind'], limitMps: number, r: number): number {
  if (kind === 'plough') return Math.min(limitMps, 60/3.6)*(.7+r*.27);
  if (tow(kind)) return Math.min(limitMps, 98/3.6)*(.87+r*.12);
  if (freight(kind)) return Math.min(limitMps, TRUCK_MAX_MPS) * (.9 + r * .08);
  if (kind === 'van') return limitMps * (.93 + r * .1);
  return limitMps * (.96 + r * .16);
}
/** The most a driver goes over the posted limit. */
export const TRAFFIC_OVER_LIMIT = 1.15;
export function trySpawnTraffic(state: TrafficState, lane: TrafficLane, progressM: number, environment: TrafficEnvironment): TrafficAgent | null {
  if (state.agents.length >= state.maxAgents || progressM < 0 || progressM > environment.availableLengthM || !Number.isFinite(progressM)) return null;
  const pick = random(state), light = 1 - freightShare(environment);
  const index = pick < light * .525 ? 0 : pick < light * .85 ? 1 : pick < light ? 2 : 3;
  const fraction=index===3?(pick-light)/(1-light):index===2?(pick/light-.85)/.15:pick/(light*.525);
  const variant=civilianVariant(index,fraction,environment);
  const template = variant ? variants[variant] : CLASSES[index]!;
  // Trucks and vans keep right: on a carriageway of several lanes they enter in its slow (right) lane.
  if (freight(template.kind) || tow(template.kind) || template.kind === 'van') {
    const slowest = (environment.lanes ?? DEFAULT_TRAFFIC_LANES).filter(l => l.direction === lane.direction && l.carriageway === lane.carriageway).sort((a, b) => a.id - b.id)[0];
    if (slowest) lane = slowest;
  }
  const clearDistance = Math.max(35, lane.speedLimitMps * 2.4) + template.lengthM;
  const blocked = state.agents.some(other => other.lane === lane.id && Math.abs(other.progressM - progressM) < clearDistance + other.lengthM)
    || (environment.obstacles ?? []).some(other => other.lane === lane.id && Math.abs(other.progressM - progressM) < clearDistance + other.lengthM)
    || (environment.keepClearOf?.() ?? []).some(car => { const gap = progressM - car.progressM; return gap > -60 && gap < 80 + car.speedMps * 6; });
  if (blocked) { state.rejectedSpawns++; return null; }
  const event: TrafficHistory = { timeS: state.elapsedS, kind: 'spawn', progressM };
  state.serial++;
  const vehicle: TrafficAgent = {
    id: `traffic-${state.serial}`, kind: template.kind, progressM, lane: lane.id, direction: lane.direction,
    speedMps: desiredTrafficSpeedMps(template.kind, lane.speedLimitMps, random(state)) * .95, accelerationMps2: 0,
    lengthM: template.lengthM, widthM: template.widthM, heightM: template.heightM, massKg: template.massKg,
    colour: PALETTE[Math.floor(random(state) * PALETTE.length)]!, desiredSpeedMps: desiredTrafficSpeedMps(template.kind, lane.speedLimitMps, random(state)),
    maxAccelerationMps2: template.acceleration, comfortableBrakeMps2: 2.5,
    brakeLights: false, indicator: 'none', fuelL: template.tankL, fuelUsedL: 0, damage: 0, distanceM: 0, stoppedS: 0, history: [event],
  };
  state.agents.push(vehicle); history(state, event); return vehicle;
}
/** `density` .45 is the usual setting: the road as busy as the place and hour make it. */
export function trafficDensity(density: number, environment: Pick<TrafficEnvironment, 'perKm' | 'region' | 'hour'>): number {
  return density / .45 * (environment.perKm ?? (/urban|town|quebec/i.test(environment.region ?? '') ? 4 : 2)) * hourShare(environment.hour ?? 12);
}
/** Bodies the physics has for ordinary traffic and racers, less two for oncoming police and the like. */
const places = (environment: TrafficEnvironment, racers: number) => Math.min((environment.bodies ?? 31) - 2 - racers, Math.round((environment.bodies ?? 31) * (environment.share ?? 1)));
/**
 * Whether one more vehicle would still find a body on coming into view, after the racers and police round the player. One that
 * found none could only wait out of sight, with the traffic behind it queueing up.
 */
function placesLeft(state: TrafficState, environment: TrafficEnvironment, visible: number): boolean {
  const at = environment.playerProgressM, reach = visible + 400;
  const racers = (environment.keepClearOf?.() ?? []).reduce((n, car) => n + (Math.abs(car.progressM - at) < reach ? 1 : 0), 0);
  return state.agents.reduce((n, v) => n + (leftBehind(v.progressM - at, environment.playerSpeedMps ?? 0) || drawingApart(v.progressM - at, v.speedMps * v.direction - (environment.playerSpeedMps ?? 0)) ? 0 : 1), 0) < places(environment, racers);
}
/**
 * The road as it already is when a drive begins: as full as the place and hour make it, within view too. Later on vehicles only
 * come in from out of view. Does nothing once anything has been on this road.
 */
export function fillRoad(state: TrafficState, environment: TrafficEnvironment): void {
  const lanes = environment.lanes ?? DEFAULT_TRAFFIC_LANES, perM = trafficDensity(state.density, environment) / 1000, reach = Math.max(100, environment.visibleDistanceM ?? 700) + 350, at = environment.playerProgressM;
  if (state.serial > 0 || perM <= 0) return;
  const cars = [...(environment.keepClearOf?.() ?? []), { progressM: at, speedMps: environment.playerSpeedMps ?? 0 }];
  // The nearest first, so that a short supply of places leaves the far end empty.
  const spots: { lane: TrafficLane; m: number }[] = [];
  for (const direction of [1, -1] as const) {
    const own = lanes.filter(lane => lane.direction === direction); if (!own.length) continue;
    for (let m = -BEHIND_M + random(state) / perM; m < reach; m += (.3 + random(state) * 1.4) / perM) spots.push({ lane: own[Math.floor(random(state) * own.length)]!, m });
  }
  for (const { lane, m } of spots.sort((a, b) => Math.abs(a.m) - Math.abs(b.m))) {
    // Nobody coming the other way starts among the cars on the grid, on a road without a median.
    if (cars.some(car => Math.abs(at + m - car.progressM) < 60 && lane.carriageway !== 'opposite')) continue;
    if (state.agents.length < places(environment, cars.length - 1)) trySpawnTraffic(state, lane, at + m, environment);
  }
}
/** This far behind a moving player a car is a dot in the mirror: its place goes to one ahead. */
export const BEHIND_M = 300;
export function leftBehind(gapM: number, playerSpeedMps: number): boolean { return playerSpeedMps > 15 && gapM < -BEHIND_M; }
/** Drawing apart from the player on either side: nobody will see it again unless the player turns round. */
export function drawingApart(gapM: number, relativeMps: number): boolean { return relativeMps * Math.sign(gapM) > 3; }

/** Speed for the last stretch before the ferry's loading ramp, where the oncoming lanes begin (src/world/ferry-terminal.ts). */
export function leavingSpeedMps(progressM: number, direction: 1 | -1): number { return direction < 0 ? 7 + Math.max(0, progressM) * .11 : Infinity; }
/** Whether a vehicle has come to the end of the route it was driving to: inside the loading ramp, or out of sight past the finish. */
export function hasLeft(progressM: number, direction: 1 | -1, routeLengthM: number): boolean { return direction < 0 ? progressM < 1.5 : progressM > routeLengthM - 1.5; }
/** SI car-following model with conservative headway, bounded acceleration and contacts.
 * Source lane direction wins. Spawn/retire occurs beyond the supplied visible extent.
 */
export function stepTraffic(state: TrafficState, dt: number, environment: TrafficEnvironment): void {
  assertStep(dt); validateEnvironment(environment); if (dt === 0) return;
  state.elapsedS += dt;
  const lanes = environment.lanes ?? DEFAULT_TRAFFIC_LANES;
  const visible = Math.max(100, environment.visibleDistanceM ?? 700);
  if (state.density > 0 && lanes.length > 0) {
    // Enough vehicles come in to keep the road as full as the place and hour ask, however fast the player goes through:
    // from ahead, oncoming ones and those the player is catching; from behind, those faster than the player.
    const perM = trafficDensity(state.density, environment) / 1000, speed = environment.playerSpeedMps ?? 0;
    const flow = (direction: 1 | -1) => { const own = lanes.filter(l => l.direction === direction); return own.length ? own.reduce((sum, l) => sum + l.speedLimitMps, 0) / own.length : 0; };
    const along = flow(1), against = flow(-1);
    const oncoming = against ? perM * Math.max(0, against + speed) : 0, caught = along ? perM * Math.max(0, speed - along) : 0, catching = along ? perM * Math.max(0, along - speed) : 0;
    const total = oncoming + caught + catching;
    state.owed = Math.min(2, (state.owed ?? 1) + total * dt);
    if (state.owed >= 1 && state.elapsedS >= state.nextSpawnS && total > 0) {
      const pick = random(state) * total, direction = pick < oncoming ? -1 : 1, ahead = pick < oncoming + caught;
      const own = lanes.filter(l => l.direction === direction), lane = own[Math.floor(random(state) * own.length)]!;
      // Outside the view on both sides: never pop in beside the player. With the near places taken by racers it looks further out.
      const spawned = placesLeft(state, environment, visible) && trySpawnTraffic(state, lane, environment.playerProgressM + (ahead ? 1 : -1) * (visible + 120 + random(state) * (250 + Math.min(1, Math.max(0, state.owed - 1) * 4) * 1100)), environment);
      // Uneven gaps, as traffic has; a place already taken is tried again shortly.
      if (spawned) state.owed -= .6 + random(state) * .8;
      state.nextSpawnS = state.elapsedS + .25;
    }
  }
  const grip = clamp(environment.grip ?? 1, .15, 1.2);
  const snapshots: TrafficObstacle[] = [...state.agents.map(v => ({ progressM: v.progressM, lane: v.lane, direction: v.direction, speedMps: v.speedMps, lengthM: v.lengthM })), ...(environment.obstacles ?? [])];
  for (const vehicle of state.agents) {
    if (environment.managedIds?.has(vehicle.id)) continue;
    const lane = lanes.find(l => l.id === vehicle.lane);
    if (!lane || lane.direction !== vehicle.direction) throw new Error('Traffic vehicle no longer matches the authoritative lane graph');
    let nearestGap = Infinity; let leadSpeed = vehicle.desiredSpeedMps;
    for (const other of snapshots) {
      if (other.lane !== vehicle.lane || other.direction !== vehicle.direction) continue;
      const signed = (other.progressM - vehicle.progressM) * vehicle.direction;
      if (signed <= .000001) continue;
      const gap = signed - (other.lengthM + vehicle.lengthM) * .5;
      if (gap < nearestGap) { nearestGap = gap; leadSpeed = other.speedMps; }
    }
    for (const stop of environment.stops ?? []) {
      const gap = (stop.progressM - vehicle.progressM) * vehicle.direction - vehicle.lengthM * .5;
      if (stop.active && stop.lane === vehicle.lane && gap >= 0 && gap < nearestGap) { nearestGap = gap; leadSpeed = 0; }
    }
    // It stops only where the road is not there yet. At either end of the route it drives on: a queue would build up there.
    const drivesOn = vehicle.direction < 0 || environment.availableLengthM >= environment.routeLengthM - .01, edgeGap = environment.availableLengthM - vehicle.progressM - vehicle.lengthM * .5;
    if (!drivesOn && edgeGap < nearestGap) { nearestGap = edgeGap; leadSpeed = 0; }
    const speed = vehicle.speedMps;
    const desired = Math.max(.1, Math.min(vehicle.desiredSpeedMps, leavingSpeedMps(vehicle.progressM, vehicle.direction), lane.speedLimitMps * TRAFFIC_OVER_LIMIT) * Math.sqrt(grip) * (1 - vehicle.damage * .6));
    const headway = 2.1 + speed * 1.65 + speed * (speed - leadSpeed) / (2 * Math.sqrt(vehicle.maxAccelerationMps2 * vehicle.comfortableBrakeMps2));
    let acceleration = vehicle.maxAccelerationMps2 * (1 - (speed / desired) ** 4 - (Math.max(2.1, headway) / Math.max(.1, nearestGap)) ** 2);
    acceleration = clamp(acceleration, -8.5 * grip, vehicle.maxAccelerationMps2);
    if (vehicle.fuelL <= 0 || vehicle.damage >= 1) acceleration = Math.min(acceleration, -.2);
    let newSpeed = Math.max(0, speed + acceleration * dt);
    let distance = (speed + newSpeed) * .5 * dt;
    const contactDistance = Math.max(0, nearestGap + leadSpeed * dt);
    if (distance > contactDistance) {
      // A contact response, not a hidden following teleport; record the damage event.
      const relativeImpact = Math.max(0, speed - leadSpeed);
      distance = contactDistance; newSpeed = Math.min(newSpeed, leadSpeed);
      if (relativeImpact > 1) {
        vehicle.damage = clamp(vehicle.damage + relativeImpact ** 2 / 1200, 0, 1);
        const event: TrafficHistory = { kind: 'collision', timeS: state.elapsedS, progressM: vehicle.progressM };
        vehicle.history.push(event); if (vehicle.history.length > 8) vehicle.history.shift(); history(state, event);
      }
    }
    vehicle.progressM += distance * vehicle.direction; vehicle.speedMps = newSpeed;
    vehicle.accelerationMps2 = acceleration; vehicle.brakeLights = acceleration < -.4 || newSpeed < .2;
    vehicle.distanceM += distance; vehicle.stoppedS = newSpeed < .2 ? vehicle.stoppedS + dt : 0;
    const rollingN = vehicle.massKg * 9.80665 * .012;
    const dragN = .5 * 1.225 * (freight(vehicle.kind) ? 5.5 : tow(vehicle.kind) ? 2.1 : vehicle.kind === 'van' ? 1.2 : .67) * speed ** 2;
    const positiveWorkJ = Math.max(0, (vehicle.massKg * Math.max(0, acceleration) + rollingN + dragN) * distance);
    const fuel = Math.min(vehicle.fuelL, positiveWorkJ / (34_200_000 * .28) + dt * .00016);
    vehicle.fuelL -= fuel; vehicle.fuelUsedL += fuel;
  }
  state.agents = state.agents.filter(vehicle => {
    const gap = vehicle.progressM - environment.playerProgressM, apart = (vehicle.speedMps * vehicle.direction - (environment.playerSpeedMps ?? 0)) * Math.sign(gap);
    // Left behind or driven away, and drawing further apart: nobody will see it again.
    const far = Math.abs(gap) > visible + (apart > 8 ? 500 : 2600);
    const outside = hasLeft(vehicle.progressM, vehicle.direction, environment.routeLengthM) || vehicle.progressM < 0 || vehicle.progressM > environment.availableLengthM;
    if (!far && !outside) return true;
    recordRetirement(state, vehicle); return false;
  });
}
