import {fieldSpeed} from './police-tactics';
import {clearanceTime,assignment,crewWalk,emptyWalk,doorSwing,excursion} from './crew-motion';
import {driverProfile,mergeRoom} from './driver-profile';
import {roadModelOf,roadModels} from '../render/road-models';
import {queueLook,standsAt} from './chain';
import {warningDistance} from './police-tactics';
import {loadGrade,loadSeconds,towPath,TOW} from './incident';
import {NOBODY_CAME_S,pullsOver,PULL_OVER,sceneOver,validWork,recoveryStep,SALVAGE_SECONDS,validRecovery,clearance,approachStation,arrivalDelay,DRIVES_ON,responders,responseSpeed,type Crew,type Incident} from './incident';
import { crossStrip, dragStrip, STRIP, stripPlace, type Strip } from './roadblock';
import { aheadMps, assignParts, BACK_UP, behindMps, BLOCKADE, blockadeModel, blockingUnits, crosswiseRad, dispatchPace, isHeavy, openLane, responseLevel, TACTICS, type ResponseLevel } from './police-tactics';
import {canTurn,advanceTurn} from './turnaround';
import { pullOver, measuredSpeed, speedMarginKmh, policeMarker, speedCheckOffset } from './speed-check';
import { DrivingEvents } from './driving-events';
import { beginChase, DRIVING, giveUp, patrolIntervalM, reaction, type Chase } from './patrol';
import { eastHasExtra } from '../world/lane-survey';
import { QueryFilterFlags, Ray } from '@dimforge/rapier3d-compat';
import type { CampaignState, RouteMetadata } from '../race/types';
import { hasPolice } from '../race/game-mode';
import type { ReplayAircraft, ReplayVehicle } from '../race/replay';
import type { Vec3, VehicleState } from '../vehicles';
import { createVehicleState, getVehicleDefinition, advanceVehicle, validateVehicleState, VEHICLE_FIXED_DT } from '../vehicles';
import type { RouteProjection, WorldRoute } from '../world/route';
import { westboundProfile } from '../world/westbound';
import { levelAcross } from '../world/race-vertical';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import { clamp, nextRandom } from '../race/random';
import { PhysicalAgentCoordinator, plausibleProgressStep, routeFollowingControl } from './physical-agents';
import { CLOSURE_DRIVING, type ClosureRoadUser, type LaneClosures } from './lane-closures';
import { footprint } from './physical-agents';
import type { PhysicalAgentContext, PhysicalRouteActor, RouteFollowerObstacle } from './physical-agents';
import { Coaster, crossesOver, levelBeside, trafficProjection, trafficRoad, trafficSection, twoWayGraph } from './far-traffic';
import { DEFAULT_TRAFFIC_LANES, isDividedLaneGraph, drawingApart, hasLeft, retireTrafficAgent } from './traffic';
import { carriagewayLayout, crossSection, twoWayLaneCentres, undividedSection } from '../world/carriageway';
import type { TrafficAgent, TrafficLane } from './traffic';
import { createHelicopter, HELICOPTER_LIMITS, stepHelicopter } from './helicopter';
import type { HelicopterState } from './helicopter';
import { PURSUIT_PRESETS } from './pursuit';
import { AIR_GUIDED_TIMING, RESPONSE_TIMING, SCENE_CLEAR_M, SCENE_PASS_MPS, contactEstimate, easeLateral, holdsLane, mayPaceLane, pickLane, leftBehind, responseModel, sightRangeM, unitHash, yieldNoticeM, yieldOffsetM } from './police-driving';
import type { PoliceContact, PoliceRole } from './police-driving';
import { moveSpare } from './rival-pace';
import type { PoliceView } from './autopilot-pit';
export type { HelicopterState } from './helicopter';
/** A driver giving way to a siren does not move over while a faster car is this many seconds from passing. */
const PASSING_S=5;
import { MODEL_IDS, type WorldActorModel } from './actor-models';
export type { WorldActorModel } from './actor-models';
export interface WorldActorHistory {
  timeS: number; id: string; kind: 'spawn' | 'dispatch' | 'withdrawing' | 'disabled' | 'impact' | 'retired' | 'spawn-blocked' | 'aircraft'; detail: string;
}
export interface WorldGroundActor extends PhysicalRouteActor {
  queue?:boolean;
  queueReleaseS?:number;
  profile?:ReturnType<typeof driverProfile>;
  departS?:number;
  incident?:Incident;
  crew?:Crew;
  model: WorldActorModel;
  status: 'cruising' | 'patrolling' | 'responding' | 'withdrawing' | 'disabled';
  lane: number; bornS: number; emergencyLights: boolean; lightPhaseS: number;
  initialTargetSpeedMps: number; damageRecorded: number; lastImpactS: number;
  history: WorldActorHistory[];
  /** Police: seconds until this driver acts on a call; absent when there is none to act on. */
  reactS?: number;
  chase?: Chase;
  restUntilS?: number;
  noticed?: Chase['reason'];
  /** Police: the racer this unit is chasing instead of the player, and how long it has been at it. */
  quarryId?: string; quarryS?: number;
  /** Police on patrol: seconds a speeding racer has been in view (negative: not interested again yet). */
  noticeS?: number;
  /** Police: parked on the outside shoulder, watching the road. */
  parked?: boolean;
  /** At a staffed check, seconds left to stow the instrument and get in. */
  boardingS?: number;
  pullingOut?: boolean;
  /** Police: the speed a rolling block has come down to; there while this unit slows down in front of the player. */
  blockMps?: number;
  /** Police: on the shoulder in front, until the player is near enough to get going. */
  waits?: boolean;
  /** Police: standing guard at a blockade or a spike strip, until then at the latest. */
  post?: { offsetM: number; untilS: number };
  /** Civilians: metres this driver has moved over to let a siren past. */
  yieldM?: number;
}
export interface WorldActorsState {
  schemaVersion: 1; rng: number; serial: number; elapsedS: number; nextDispatchS: number; nextAircraftS: number;
  ground: WorldGroundActor[]; helicopter: HelicopterState | null;
  retired: number; rejectedSpawns: number; history: WorldActorHistory[];
  /** The spike strip on the road, and when the next one or the next blockade may be set up. */
  strip?: Strip; nextStripS?: number; nextBlockadeS?: number;
  /** Where the police last had the player, kept while units are called. */
  contact?: PoliceContact;
  /** Whether units were called on the last tick; the first call after a quiet spell takes time to be answered. */
  called?: boolean;
  patrolDueM?: number;
  /** The open lane of the blockade that stands, for the racers. */
  passage?:{station:number;offset:number;expires:number};
}
/** Stable live map: only actual promoted rigid bodies appear here. */
export interface WorldActorScene { ground: ReadonlyMap<string, WorldGroundActor>; helicopter: HelicopterState | null }
export interface WorldActorOptions {
  visibleRadiusM?: number; spawnRadiusM?: number; retirementRadiusM?: number;
  terrainHeightAt?: (x: number, z: number) => number | undefined;
}
const MAX_GROUND = 102;
/** Sideways speed of a civilian's lane change: about three seconds across a 3.6 m lane. */
const TRAFFIC_LANE_CHANGE_MPS = 1.2;
const LOST_ACTOR_CLEARANCE_M = 20;
/** A knock that changes the player's speed by this much, metres per second, is one that both drivers stop for. */
const FELT_MPS=1.2;
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const angle = (n: number) => Math.atan2(Math.sin(n), Math.cos(n));
function roadRotation(heading: number, grade: number) {
  const pitch = -Math.atan(grade), s = Math.sin(pitch / 2), c = Math.cos(pitch / 2);
  return { x: Math.cos(heading / 2) * s, y: Math.sin(heading / 2) * c, z: -Math.sin(heading / 2) * s, w: Math.cos(heading / 2) * c };
}
function turnRotation(q: NonNullable<VehicleState['rotation']>, turn: number) {
  const s = Math.sin(turn / 2), c = Math.cos(turn / 2);
  return { x: c * q.x + s * q.z, y: c * q.y + s * q.w, z: c * q.z - s * q.x, w: c * q.w - s * q.y };
}
function gradeRotation(q: NonNullable<VehicleState['rotation']>, heading: number, gradeChange: number) {
  // Rotate the existing orientation around the new heading's world right axis.
  // This transports its pitch/roll offset instead of replacing a migrated pose
  // with a fresh perfectly level quaternion.
  const s = Math.sin(-gradeChange / 2), c = Math.cos(-gradeChange / 2), x = Math.cos(heading) * s, z = -Math.sin(heading) * s;
  return { x: c * q.x + x * q.w - z * q.y, y: c * q.y + z * q.x - x * q.z,
    z: c * q.z + z * q.w + x * q.y, w: c * q.w - x * q.x - z * q.z };
}
export function createWorldActors(seed: number, elapsedS = 0): WorldActorsState {
  if (!Number.isSafeInteger(seed) || seed < 0 || !Number.isFinite(elapsedS) || elapsedS < 0) throw new Error('Invalid world actor seed or clock');
  return { schemaVersion: 1, rng: (seed ^ 0xa94d61f3) >>> 0, serial: 0, elapsedS, nextDispatchS: elapsedS + 12, nextAircraftS: elapsedS,
    ground: [], helicopter: null, retired: 0, rejectedSpawns: 0, history: [] };
}
function record(state: WorldActorsState, actor: WorldGroundActor | null, kind: WorldActorHistory['kind'], detail: string, id = actor?.id ?? 'aircraft'): void {
  const entry = { timeS: state.elapsedS, id, kind, detail };state.history.push(entry);if (state.history.length > 64) state.history.shift();
  if (actor) { actor.history.push({ ...entry });if (actor.history.length > 8) actor.history.shift(); }
}
function random(state: WorldActorsState): number { let value: number;[state.rng, value] = nextRandom(state.rng);return value; }
/** A unit follows a speeding racer for this long at most, then goes back to its patrol. */
const RIVAL_CHASE_S = 45, RIVAL_NOTICE_S = 2;
/** A helicopter this far from the player has lost the chase and goes home; another may come 45 s later. */
const AIRCRAFT_LOST_M = 2600, GROUND_CELL_M = 24;
/** Lane centres and the lines between them: a motorcycle fits there. */
const withGaps=(centres:readonly number[])=>centres.flatMap((centre,i)=>i?[(centre+centres[i-1]!)/2,centre]:[centre]);
/** What a responding unit plans with in bends and on the brakes; the tyres themselves are everyone's. */
interface Quarry { id: string; progressM: number; lateralM: number; speedMps: number; inSight: boolean }
/** Steps between two looks of an ordinary driver at its lane, and which of them is this car's. */
const CIVILIAN_LOOK_STEPS=4;
const looksAt=(id:string)=>id.charCodeAt(id.length-1);
/** Seconds a racer or a police car needs to answer a car that was not there before: to get back into its own lane, or down to its speed. */
const APPEAR_CLEAR_S = 5;
/** Whether a vehicle already on the road would meet another that appeared at `place`, in its lane, too soon to do anything about it. */
function runsInto(other: Pick<RouteFollowerObstacle, 'progressM' | 'laneOffsetM' | 'speedMps' | 'direction' | 'standOffM'>, place: { progressM: number; laneOffsetM: number; speedMps: number }): boolean {
  if (other.standOffM !== undefined || Math.abs(other.laneOffsetM - place.laneOffsetM) > 2.6) return false;
  const aheadM = (place.progressM - other.progressM) * other.direction, closingMps = other.speedMps - place.speedMps * other.direction;
  return aheadM > 0 && closingMps > 0 && aheadM < 15 + closingMps * APPEAR_CLEAR_S;
}
/** Steps for which a car whose measured place jumps is kept where it was. */
const HELD_STEPS=12;
/** Sets the lane limits, or takes them off. Actors are saved, and a save refuses a field that is there but `undefined`. */
function keepLaneLimits(actor: WorldGroundActor, limits: [number, number] | undefined): void {
  if (limits) actor.laneLimitsM = limits; else delete actor.laneLimitsM;
}
/** A crew gets out within this distance of the wreck, and an officer within this one of a driver who has stopped, metres; and how long a patrol car waits for one who is still outside, seconds. */
const SCENE_M=70,AT_WINDOW_M=25,BOARDING_S=1.9;
/** A unit that leaves a chase slower than this stays in its lane while somebody faster by so much is within so many seconds behind it. */
const CROSS_OVER={slowMps:20,fasterMps:6,gapS:9} as const;
/** Owns civilian/police lifecycle and far integration; the shared coordinator owns near bodies and controls.
 * Tick order: beforePhysics -> coordinator.prepare -> PhysicsWorld.step -> coordinator.finish
 * -> afterPhysics -> stepCampaign(managedTrafficIds) -> coordinator.synchronizeFar.
 */
export class WorldActorManager {
  private readonly visible = new Map<string, WorldGroundActor>();
  readonly scene: WorldActorScene = { ground: this.visible, helicopter: null };
  readonly managedTrafficIds = new Set<string>();
  readonly options: Required<Pick<WorldActorOptions, 'visibleRadiusM' | 'spawnRadiusM' | 'retirementRadiusM'>> & Pick<WorldActorOptions, 'terrainHeightAt'>;
  private readonly registered = new Map<string, WorldGroundActor>();
  private campaign: CampaignState | null = null;
  private preparedAt: number | null = null;
  private readonly previousProgress = new Map<string, number>();
  /** Civilians' lane offset as they drift across a lane change, and when each may next decide to change lane. */
  private readonly coasters=new Map<string,Coaster>();
  private readonly laneDrift = new Map<string, number>();
  private readonly nextLaneDecisionS = new Map<string, number>();
  private readonly proposedLane = new Map<string, number>();
  private readonly signalling = new Map<string, { side: 'left' | 'right'; untilS: number }>();
  nearbyPursuers = 0;
  /** The helicopter has the player in view: units then know where the player is, are sent sooner and work together ahead. */
  airGuidance = false;
  observedRaceIncident = false;
  /** A responding unit with its lights on is close to a player who is still driving on. */
  failingToStop = false;
  /** A responding unit or the helicopter's searchlight can see the player: escaping a chase needs this false for a while. */
  seenByPolice = false;
  /** Who could report what the player is doing now: a police unit, an ordinary driver, or nobody. */
  witness: 'police' | 'public' | 'none' = 'none';
  /** Which units currently have a clear view of the car they are after, refreshed ten times a second. */
  private readonly sight = new Map<string, boolean>();
  /** The lane each unit has chosen, reconsidered ten times a second. */
  private readonly laneGoals = new Map<string, { goalM: number; atS: number }>();
  private publicWitness = false;
  private playerPlace = { progressM: 0, lateralM: 0 };
  private lastLookAt = -1;
  /** Ground heights the aircraft has looked up, by cell. */
  private readonly groundCells = new Map<string, number>();
  constructor(readonly coordinator: PhysicalAgentCoordinator, readonly route: WorldRoute, options: WorldActorOptions = {}) {
    this.options = { visibleRadiusM: options.visibleRadiusM ?? 700, spawnRadiusM: options.spawnRadiusM ?? 1000, retirementRadiusM: options.retirementRadiusM ?? 3300, terrainHeightAt: options.terrainHeightAt };
    const o = this.options;
    if (![o.visibleRadiusM, o.spawnRadiusM, o.retirementRadiusM].every(Number.isFinite) || o.visibleRadiusM < 100 || o.spawnRadiusM < o.visibleRadiusM + 100 || o.retirementRadiusM < o.spawnRadiusM + 500) throw new Error('Invalid world actor visibility budget');
  }
  private attach(campaign: CampaignState): WorldActorsState {
    if (this.campaign && this.campaign !== campaign) throw new Error('Reset world actors before replacing the campaign');
    const state = campaign.worldActors ??= createWorldActors(campaign.seed, campaign.elapsedS);
    if (!this.campaign) validateWorldActors(state);
    this.campaign = campaign;
    if(!hasPolice(campaign)){
      for(const actor of state.ground)if(actor.kind==='police')this.retire(state,actor,'Police switched off in Freeplay.');
      state.helicopter=null;this.scene.helicopter=null;delete state.contact;
      if(campaign.pursuit.activeUnits)campaign.pursuit.activeUnits=0;
    }
    for (const actor of state.ground) if (!this.registered.has(actor.id)) {
      this.coordinator.registerActor(actor);this.registered.set(actor.id, actor);
      if (actor.kind === 'civilian') this.managedTrafficIds.add(actor.id);
    }
    this.scene.helicopter = state.helicopter;
    return state;
  }
  private lanes(metadata: RouteMetadata): readonly TrafficLane[] { return metadata.trafficLanes ?? DEFAULT_TRAFFIC_LANES; }
  private laneOffset(lane: TrafficLane, metadata: RouteMetadata, progressM: number): number {
    const peers = this.lanes(metadata).filter(item => item.direction === lane.direction).sort((a,b) => a.id-b.id);
    if (isDividedLaneGraph(this.lanes(metadata))) {
      // Lanes are counted from the right (slow) lane of their own carriageway. The other
      // direction's carriageway is the mirror image of this one across the median barrier.
      const width = trafficRoad(this.route, progressM, lane.direction).width, layout = carriagewayLayout(width);
      const centre = layout.laneCentresM[Math.min(layout.lanes - 1, Math.max(0, peers.findIndex(item => item.id === lane.id)))]!;
      if (lane.carriageway !== 'opposite') return centre;
      // The divided road to Hope narrows into a two-way one: its other direction drifts in from its own side of that road.
      const across = trafficSection(this.route, progressM, width).centreM - centre, share = this.route.dividedShare(progressM);
      if (share >= 1) return across;
      const theirs = twoWayLaneCentres(width, eastHasExtra(this.route, progressM)).theirs, at = theirs[Math.min(theirs.length - 1, Math.max(0, peers.findIndex(item => item.id === lane.id)))]!;
      return at + (across - at) * share;
    }
    if (twoWayGraph(this.route, progressM)) {
      // Two-way undivided road: each direction keeps to its own side of the centre line.
      const two = twoWayLaneCentres(this.route.sample(progressM).width, eastHasExtra(this.route, progressM)), side = lane.direction > 0 ? two.ours : two.theirs;
      const at = side[Math.min(side.length - 1, Math.max(0, peers.findIndex(item => item.id === lane.id)))]!, share = this.route.dividedShare(progressM);
      if (share <= 0) return at;
      // Where this road is divided for a while, traffic the other way has a carriageway of its own beyond the median.
      const width = trafficRoad(this.route, progressM, lane.direction).width, layout = carriagewayLayout(width);
      const slow = layout.laneCentresM[0]!;
      const goal = lane.direction > 0 ? slow : trafficSection(this.route, progressM, width).centreM - slow;
      return at + (goal - at) * share;
    }
    const halfWidth = this.route.sample(progressM).width * .5;
    return lane.direction * Math.min(halfWidth - .3, (Math.max(0, peers.findIndex(item=>item.id===lane.id)) + .5) * Math.min(lane.widthM, halfWidth / Math.max(1,peers.length)));
  }
  /** Lateral range of a lane target: the other carriageway's lanes, or this carriageway plus its outside paved shoulder for a responding unit. */
  /** At a crash scene the paved shoulder on its own side belongs to the road, for the cars that were hit and for the crews. */
  /** Whether something is parked on the shoulder that a unit would run into on its last `gapM` to the scene, with room to pull in behind it. Police and firefighters stop short of it instead when that would be tight. */
  private parkedBefore(actor:WorldGroundActor,gapM:number):boolean{
    const edge=actor.laneLimitsM?.[actor.direction===1?1:0],length=getVehicleDefinition(actor.vehicle.definitionId).lengthM;
    return edge!==undefined&&gapM<260&&this.coordinator.obstacles.some(o=>{const ahead=(o.progressM-actor.progressM)*actor.direction,room=(length+o.lengthM)/2;
      return o.id!==actor.id&&o.speedMps<1.5&&ahead>-room-1&&ahead<gapM-(actor.crew?.slot===1||actor.crew?.slot===3?room+6:30)&&Math.abs(o.laneOffsetM-edge)<2.6;});
  }
  /** The lane a crew drives in: its own, and for the last stretch the one beside the shoulder it will stop on. */
  private crewLane(actor:WorldGroundActor,metadata:RouteMetadata,gapM:number):TrafficLane|undefined{
    const lanes=this.lanes(metadata),own=lanes.find(l=>l.id===actor.lane);if(!own||gapM>300)return own;
    return lanes.filter(l=>l.direction===own.direction&&l.carriageway===own.carriageway).reduce((a,b)=>b.id<a.id?b:a,own);
  }
  /** Whether traffic stands in the lane ahead of a crew while the shoulder beside it is free: then it goes along there. */
  private jamAhead(actor:WorldGroundActor):boolean{
    const edge=actor.laneLimitsM?.[actor.direction===1?1:0];if(edge===undefined)return false;
    let stands=false;
    for(const o of this.coordinator.obstacles){
      const ahead=(o.progressM-actor.progressM)*actor.direction;
      if(o.id===actor.id||ahead<0||ahead>80||o.speedMps>3)continue;
      if(Math.abs(o.laneOffsetM-edge)<2.3)return false;
      if(ahead<50&&Math.abs(o.laneOffsetM-edge)<6)stands=true;
    }
    return stands;
  }
  /** Whether a tow truck can go past a wreck that stands clear of its lane and stop in front of it: nothing is parked there. */
  private roomAhead(actor:WorldGroundActor,job:WorldGroundActor,metadata:RouteMetadata):boolean{
    const wreck=this.coordinator.obstacles.find(o=>o.id===job.id),edge=actor.laneLimitsM?.[actor.direction===1?1:0];
    if(!wreck||edge===undefined||getVehicleDefinition(job.vehicle.definitionId).lengthM>TOW.longestM||Math.abs(wreck.laneOffsetM-edge)>2.6)return false;
    const lane=this.crewLane(actor,metadata,0);if(lane&&Math.abs(wreck.laneOffsetM-this.laneOffset(lane,metadata,job.progressM))<(wreck.widthM+getVehicleDefinition(actor.vehicle.definitionId).widthM)/2+.3)return false;
    return !this.coordinator.obstacles.some(o=>{const ahead=(o.progressM-job.progressM)*actor.direction;return o.id!==actor.id&&o.id!==job.id&&o.speedMps<2&&ahead>0&&ahead<TOW.aheadM+16&&Math.abs(o.laneOffsetM-edge)<2.6;});
  }
  /** From the shoulder back into its lane, once nobody is coming; whoever stands behind lets it in. True while it is still on the way over. */
  private rejoin(actor:WorldGroundActor,goalM:number,speedMps:number):boolean{
    const width=getVehicleDefinition(actor.vehicle.definitionId).widthM,away=Math.abs(actor.laneOffsetM-goalM),own=Math.max(0,actor.vehicle.speedMps);
    const coming=away>.6&&own<12&&this.coordinator.obstacles.some(o=>o.id!==actor.id&&o.direction===actor.direction&&Math.abs(o.laneOffsetM-goalM)<(o.widthM+width)/2+.3&&
      (o.progressM-actor.progressM)*actor.direction<14&&(o.progressM-actor.progressM)*actor.direction>(o.speedMps<1.5?-4:-14-Math.max(0,o.speedMps-own)*5));
    actor.targetSpeedMps=coming?0:speedMps;
    if(!coming)actor.laneOffsetM=easeLateral(actor.laneOffsetM,goalM,Math.max(own,3),VEHICLE_FIXED_DT);
    return away>.6;
  }
  /** Nobody gets out in a queue on the way there: a crew at the wreck, an officer behind whoever has stopped for them, or at a post. */
  private getsOut(state:WorldActorsState,actor:WorldGroundActor):boolean{
    if(actor.crew){const job=state.ground.find(a=>a.id===actor.crew!.job);return !!job?.incident&&Math.abs(job.progressM-actor.progressM)<SCENE_M;}
    if(actor.incident||actor.post)return true;
    const quarry=this.quarryOf(actor);
    return !!quarry&&Math.abs(quarry.speedMps)<.6&&distance(quarry.position,actor.vehicle.position)<AT_WINDOW_M;
  }
  private quarryOf(actor:WorldGroundActor):VehicleState|undefined{return actor.quarryId===undefined?this.coordinator.physics.state:this.coordinator.states.get(actor.quarryId);}
  /** Whoever they had stopped drives off: the officer runs back, and the car waits for them (BOARDING_S). */
  private callBack(actor:WorldGroundActor,length:number):void{
    const car=actor.vehicle;if(actor.kind!=='police'||actor.crew||actor.incident||actor.post||!car.outside)return;
    const quarry=this.quarryOf(actor),end=2*length/1.22+19;if(actor.emergencyLights&&quarry&&Math.abs(quarry.speedMps)<1.5||end-car.crewTime!<=BOARDING_S)return;
    car.crewTime=end-BOARDING_S;
  }
  private limitToShoulder(actor:WorldGroundActor,context:PhysicalAgentContext):TrafficLane|undefined{
    const lane=this.lanes(context.routeMetadata).find(l=>l.id===actor.lane),width=getVehicleDefinition(actor.vehicle.definitionId).widthM;
    if(actor.direction<0&&lane?.carriageway!=='opposite'){
      const paved=this.route.sample(actor.progressM).width,two=twoWayLaneCentres(paved,eastHasExtra(this.route,actor.progressM));
      keepLaneLimits(actor,[undividedSection(paved).pavedLeftM+width/2+.3,two.centreLineM-width/2-.2]);
    }else keepLaneLimits(actor,this.laneLimits(lane,actor.progressM,width,true));
    return lane;
  }
  private laneLimits(lane: TrafficLane | undefined, progressM: number, widthM: number, shoulder = false): [number, number] | undefined {
    const width = this.route.sample(progressM).width;
    if (lane?.carriageway === 'opposite') { const o = trafficSection(this.route, progressM, width); // Where that carriageway drifts in, so do its limits; there is no median to keep off there.
      const share = this.route.dividedShare(progressM), slip = share < 1 ? (o.pavedInnerM - twoWayLaneCentres(width, eastHasExtra(this.route, progressM)).centreLineM) * (1 - share) : 0;
      return [o.pavedOuterM - slip + widthM / 2 + .3, o.pavedInnerM - slip - widthM / 2 - .3]; }
    if (!shoulder) return undefined;
    if (this.route.twoWayAt(progressM)) {
      // This side of the centre line and its paved shoulder: a responding unit never takes the opposing lane.
      const two = twoWayLaneCentres(width, eastHasExtra(this.route, progressM));
      return [two.centreLineM + widthM / 2 + .2, undividedSection(width).pavedRightM - widthM / 2 - .3];
    }
    const c = crossSection(width);
    return [c.leftEdgeM + widthM / 2 + .2, c.pavedRightM - widthM / 2 - .3];
  }
  /** The other carriageway is modelled only where the route draws it (not in tunnels or exclusions). */
  private laneAvailable(lane: TrafficLane, progressM: number): boolean {
    return lane.carriageway !== 'opposite' || [0, 60, 120].every(d => this.route.hasOppositeCarriageway(clamp(progressM + d * lane.direction, 0, this.route.length)));
  }
  private createGround(state: WorldActorsState, model: WorldActorModel, id: string, lane: TrafficLane, progressM: number, metadata: RouteMetadata, speedMps: number, traffic?: TrafficAgent, parkedOffsetM?: number): WorldGroundActor | null {
    const def = getVehicleDefinition(MODEL_IDS[model]), sample = trafficRoad(this.route, progressM, lane.direction), offset = parkedOffsetM ?? this.laneOffset(lane,metadata,progressM);
    const share = lane.direction > 0 || !twoWayGraph(this.route, progressM) ? 0 : this.route.dividedShare(progressM);
    // Not half-way across to its own carriageway.
    const fits = parkedOffsetM !== undefined ? true : share > 0 ? share === 1 && this.route.hasOppositeCarriageway(progressM) : lane.carriageway === 'opposite' ? this.laneAvailable(lane, progressM) : Math.abs(offset) + def.widthM * .5 + .1 <= sample.width * .5;
    if (!fits || lane.carriageway !== 'opposite' && metadata.laneClosures?.covers(progressM, 330) || progressM < def.lengthM || progressM > this.route.length - def.lengthM || state.ground.length >= MAX_GROUND) return null;
    const vehicle = createVehicleState(def, { x: sample.x + Math.cos(sample.heading) * offset, y: sample.y + ROAD_SURFACE_RISE_M + def.cogHeightM + levelBeside(this.route, progressM, offset, sample.heading, sample.width, lane.direction), z: sample.z - Math.sin(sample.heading) * offset });
    vehicle.heading = angle(sample.heading + (lane.direction < 0 ? Math.PI : 0));vehicle.rotation = roadRotation(vehicle.heading, sample.grade * lane.direction);
    vehicle.speedMps = Math.max(0,Math.min(speedMps,def.stockTopSpeedMps));
    const idealGear = def.gearRatios.findIndex(ratio => vehicle.speedMps / def.wheelRadiusM * ratio * def.finalDrive * 60 / (2 * Math.PI) < def.redlineRpm * .8);
    vehicle.gear = Math.max(1,(idealGear < 0 ? def.gearRatios.length - 1 : idealGear) + 1);
    vehicle.engineRpm = clamp(vehicle.speedMps / def.wheelRadiusM * def.gearRatios[vehicle.gear-1]! * def.finalDrive * 60 / (2*Math.PI),def.idleRpm,def.redlineRpm);
    for (const wheel of Object.values(vehicle.wheels)) wheel.angularSpeedRad = vehicle.speedMps / def.wheelRadiusM;
    if (traffic) { vehicle.fuelL = Math.min(def.fuelCapacityL,traffic.fuelL);vehicle.fuelUsedL = traffic.fuelUsedL;vehicle.distanceM = traffic.distanceM;vehicle.damage.structure = traffic.damage;vehicle.damage.body = traffic.damage;vehicle.cosmetics.paint = traffic.colour; }
    const police = model.startsWith('police-');
    const actor: WorldGroundActor = { id,kind:police?'police':'civilian',model,vehicle,progressM,lane:lane.id,laneOffsetM:offset,direction:lane.direction,targetSpeedMps:traffic?.desiredSpeedMps??lane.speedLimitMps,
      initialTargetSpeedMps:traffic?.desiredSpeedMps??lane.speedLimitMps,active:true,headwayS:police?1.25:1.8,maxAccelerationMps2:traffic?.maxAccelerationMps2??2.5,transportFarPose:false,
      status:police?'patrolling':'cruising',bornS:state.elapsedS,emergencyLights:false,lightPhaseS:0,damageRecorded:traffic?.damage??0,lastImpactS:0,history:[],
      ...(parkedOffsetM!==undefined?{parked:true,...(unitHash(id+state.rng)<.45?{boardingS:1.8}:{})}:{}) };
    if(lane.carriageway==='opposite'||share>0)keepLaneLimits(actor,this.laneLimits({...lane,carriageway:'opposite'},progressM,def.widthM));
    const player = this.coordinator.physics.state;
    const overlaps = (other:VehicleState) => { const d=getVehicleDefinition(other.definitionId);return distance(vehicle.position,other.position)<Math.hypot(def.lengthM,def.widthM)*.5+Math.hypot(d.lengthM,d.widthM)*.5+1; };
    if (parkedOffsetM === undefined && this.coordinator.obstacles.some(other => runsInto(other, { progressM, laneOffsetM: offset, speedMps: vehicle.speedMps * lane.direction }))) { state.rejectedSpawns++; return null; }
    if (overlaps(player) || state.ground.some(other=>overlaps(other.vehicle)) || (this.campaign?.rivals??[]).some(rival=>rival.status!=='queued'&&overlaps(rival.vehicle))) { state.rejectedSpawns++;return null; }
    state.ground.push(actor);this.coordinator.registerActor(actor);this.registered.set(id,actor);
    if (traffic) this.managedTrafficIds.add(id);
    record(state,actor,police?'dispatch':'spawn',police?'Original fictional patrol entered from outside the visible area.':'Civilian entered its authored directional lane.');return actor;
  }
  private syncTraffic(campaign: CampaignState, actor: WorldGroundActor, dt = 0): void {
    const traffic=campaign.traffic.agents.find(item=>item.id===actor.id);if(!traffic)return;
    const def=getVehicleDefinition(actor.vehicle.definitionId),v=actor.vehicle;
    traffic.progressM=actor.progressM;traffic.speedMps=Math.max(0,v.speedMps);traffic.accelerationMps2=v.accelerationMps2;
    traffic.fuelL=v.fuelL;traffic.fuelUsedL=v.fuelUsedL;traffic.distanceM=v.distanceM;traffic.damage=v.damage.structure;
    traffic.lengthM=def.lengthM;traffic.widthM=def.widthM;traffic.heightM=def.heightM;traffic.massKg=def.massKg;
    const signal=this.signalling.get(actor.id);traffic.indicator=signal&&signal.untilS>campaign.elapsedS?signal.side:'none';traffic.lane=actor.lane;
    traffic.brakeLights=v.accelerationMps2<-.4||Math.abs(v.speedMps)<.2;traffic.stoppedS=Math.abs(v.speedMps)<.2?traffic.stoppedS+dt:0;
  }
  private spawnPolice(campaign:CampaignState,state:WorldActorsState,context:PhysicalAgentContext):void {
    if(!hasPolice(campaign))return;
    const called=campaign.pursuit.requestedGroundUnits>0,timing=RESPONSE_TIMING[campaign.pursuit.difficulty],guided=this.airGuidance?AIR_GUIDED_TIMING:1;
    // A new call is answered after a while, neither at once nor when the next routine patrol would have come by.
    if(called&&state.called===false)state.nextDispatchS=state.elapsedS+(Math.abs(this.coordinator.physics.state.speedMps)<25?Math.min(2,timing.firstS):timing.firstS);
    state.called=called;
    if(state.elapsedS<state.nextDispatchS||campaign.pursuit.stage==='caught')return;
    const police=state.ground.filter(actor=>actor.kind==='police'&&!actor.post&&!isHeavy(actor.model)&&actor.status!=='disabled'&&(actor.status!=='withdrawing'||actor.reactS!==undefined));
    const level=campaign.pursuit.difficulty,requested=Math.max(1,campaign.pursuit.requestedGroundUnits),response=responseLevel(campaign.pursuit.heat);
    if(!called){
      state.patrolDueM??=context.playerProgressM+random(state)*patrolIntervalM(context.playerProgressM);
      if(context.playerProgressM<state.patrolDueM)return;
    }
    const speed=Math.abs(this.coordinator.physics.state.speedMps);
    const behind=police.filter(actor=>(context.playerProgressM-actor.progressM)*actor.direction>0).length,ahead=police.length-behind;
    // A slow or stopped player with every unit in front: one more comes up from behind, or nobody would reach them.
    const strayed=called&&police.length>0&&police.length<=requested&&behind===0&&speed<15;
    if(called&&!strayed&&police.length>=requested)return;
    if(state.ground.length>=MAX_GROUND){
      const spare=state.ground.find(a=>a.kind==='civilian'&&!this.visible.has(a.id));
      if(!spare)return;
      this.retire(state,spare);retireTrafficAgent(campaign.traffic,spare.id);
    }
    state.nextDispatchS=state.elapsedS+(called?timing.nextS*guided*dispatchPace(response)*Math.max(1,patrolIntervalM(context.playerProgressM)/8000):1);
    const pick=random(state),park=random(state)<.5,responders=police.filter(actor=>actor.status==='responding');
    const model=responseModel({called:called&&level!=='relaxed',quarryMps:speed,heat:level==='relentless'?100:campaign.pursuit.heat,roadGrip:context.environment?.grip??1,riders:responders.filter(actor=>actor.model==='police-motorcycle').length,units:requested,pick,kind:called?random(state):1});
    // On a divided highway responders use this carriageway. Ambient patrols, and responses to a
    // player faster than a patrol car, enter ahead and are caught up with; others close from behind.
    const lanes=this.lanes(context.routeMetadata),divided=isDividedLaneGraph(lanes),def=getVehicleDefinition(MODEL_IDS[model]);
    // They come from both sides: one from behind first, then as many in front, where they can slow the car down. Nobody catches a car faster than theirs from behind.
    const quick=speed>Math.min(def.stockTopSpeedMps*.8,58),aheadFirst=called?quick||behind>ahead:park||divided;
    // A patrol behind a player who is already faster than it would never be met.
    const signs=aheadFirst?(!called&&speed>25?[1,1,1,1]:[1,-1,1,-1]):[-1,1,-1,1];
    // First where the road is loaded: a car without a road under it cannot come into view.
    const offsets=signs.map((sign,index)=>sign*(called?this.options.visibleRadiusM+130+index*60:this.options.spawnRadiusM+index*85));
    if(called&&context.hasPromotionCoverage)offsets.push(...signs.map((sign,index)=>sign*(this.options.spawnRadiusM+index*85)));
    const posts=state.ground.filter(actor=>actor.post);
    for(const [index,offset] of offsets.entries()){
      let progress=context.playerProgressM+offset;
      // On a bend the road brings it nearer than its distance along it: a little further back it is out of view again.
      if(called)for(let k=0;k<8&&distance(this.route.sample(clamp(progress,0,this.route.length)),this.coordinator.physics.state.position)<this.options.visibleRadiusM+110;k++)progress+=Math.sign(offset)*40;
      if(progress<20||progress>Math.min(this.route.length,context.routeMetadata.availableLengthM)-20)continue;
      if(posts.some(post=>Math.abs(post.progressM-progress)<150))continue;
      // Called units join the player's own direction; an ambient patrol on a two-way road may be oncoming.
      // A patrol can also approach on the surveyed westbound road. One that is to stand on the shoulder and watch comes on our side.
      const oncoming=!called&&offset>0&&!(called&&this.route.twoWayAt(progress))&&(this.route.undividedAt(progress)||!called&&!park&&westboundProfile(this.route.id,progress));
      const lane=divided?lanes.filter(item=>item.direction===1).sort((a,b)=>a.id-b.id)[0]:lanes.find(item=>item.direction===(oncoming?-1:1));if(!lane)continue;
      const point=trafficRoad(this.route,progress,lane.direction);if(distance(point,this.coordinator.physics.state.position)<this.options.visibleRadiusM+100)continue;
      const spot=park&&!called&&lane.direction===1&&offset>0&&!context.routeMetadata.laneClosures?.covers(progress,180)?speedCheckOffset(this.route,progress,def.widthM):undefined;
      const actor=this.createGround(state,model,`police-${state.serial+1}`,lane,progress,context.routeMetadata,spot!==undefined?0:called?this.arrivalMps(progress,offset,speed,lane.speedLimitMps,def.stockTopSpeedMps):lane.speedLimitMps,undefined,spot);
      // Behind a slow player the road may not be loaded so far back: the unit drives up without a body until it is.
      if(actor&&called&&index<signs.length&&!(offset<0&&speed<30)&&context.hasPromotionCoverage&&!context.hasPromotionCoverage(actor.vehicle,progress,true)){this.withdrawSpawn(state,actor);continue;}
      if(actor){if(!called)state.patrolDueM=context.playerProgressM+patrolIntervalM(progress)*(.7+.6*random(state));state.serial++;actor.targetSpeedMps=spot===undefined?actor.initialTargetSpeedMps:0;actor.status=called?'responding':'patrolling';actor.emergencyLights=called;return;}
    }
    state.rejectedSpawns++;record(state,null,'spawn-blocked','No unobstructed out-of-view source road position was available.','police-dispatch');
  }
  private readonly stuckSince=new WeakMap<WorldGroundActor,number>();
  private readonly heldPlace=new WeakMap<WorldGroundActor,number>();
  private readonly bodiless=new WeakMap<WorldGroundActor,number>();
  private grip=1;
  private readonly walk=emptyWalk();
  private readonly loadPoint={x:0,z:0};
  private nextTrapLookS=-1;
  /** Blockades and spike strips: well ahead and out of sight, on a straight and open piece of road, with a way past each. */
  private setTraps(campaign:CampaignState,state:WorldActorsState,context:PhysicalAgentContext,player:Quarry,level:ResponseLevel):void{
    const laid=this.coordinator.laid;laid.length=0;
    const strip=state.strip;
    if(strip&&!strip.pulledM)laid.push({id:'strip',progressM:strip.station,laneOffsetM:strip.offset,direction:1,speedMps:0,lengthM:.5,widthM:STRIP.widthM});
    if(level<4||!player.inSight||player.speedMps<8||campaign.pursuit.stage==='caught'||state.elapsedS<this.nextTrapLookS&&this.nextTrapLookS-state.elapsedS<2)return;
    this.nextTrapLookS=state.elapsedS+1;
    const difficulty=campaign.pursuit.difficulty,tuning=TACTICS[difficulty],end=Math.min(this.route.length,context.routeMetadata.availableLengthM)-200;
    const block=state.elapsedS>=(state.nextBlockadeS??0),spikes=!strip&&!block&&state.elapsedS>=(state.nextStripS??0)&&(difficulty!=='relaxed'||level>=5);
    if(!block&&!spikes||state.ground.length>MAX_GROUND-4)return;
    const from=player.progressM+Math.max(BLOCKADE.leadM,player.speedMps*BLOCKADE.leadS,
      warningDistance(player.speedMps,context.environment?.grip??1));
    for(let m=from;m<from+BLOCKADE.searchM&&m<end;m+=BLOCKADE.stepM){
      if(campaign.rivals.some(r=>Math.abs(m-r.progressM)<warningDistance(r.speedMps,context.environment?.grip??1)))continue;
      if(!this.openStretch(m,context)||state.ground.some(actor=>actor.kind==='police'&&Math.abs(actor.progressM-m)<(actor.post?500:150))||strip&&Math.abs(strip.station-m)<500)continue;
      if(block?this.placeBlockade(state,context,m,level):this.layStrip(state,context,m)){
        if(block){state.nextBlockadeS=state.elapsedS+tuning.blockadeEveryS;state.nextStripS=Math.max(state.nextStripS??0,state.elapsedS+tuning.blockadeEveryS*.4);}
        else state.nextStripS=state.elapsedS+tuning.stripEveryS;
        return;
      }
    }
  }
  /** Straight, level and open road on which a driver sees what stands on it in time to stop. */
  private openStretch(m:number,context:PhysicalAgentContext):boolean{
    if(m<400||distance(this.route.sample(m),this.coordinator.physics.state.position)<this.options.visibleRadiusM+100||context.routeMetadata.laneClosures?.covers(m,300))return false;
    const here=this.route.sample(m),twoWay=this.route.twoWayAt(m);
    for(let d=-BLOCKADE.straightM;d<=40;d+=20){
      const p=this.route.sample(m+d);
      if(!['road','unknown'].includes(p.structure??'road')||Math.abs(p.grade)>BLOCKADE.gradeMost||Math.abs(angle(p.heading-here.heading))>BLOCKADE.turnRad||this.route.twoWayAt(m+d)!==twoWay)return false;
      // Not over a crest that hides it.
      if(d<-60&&p.y+1.1+(here.y+.9-p.y-1.1)*.5<this.route.sample(m+d/2).y+.35)return false;
    }
    return true;
  }
  private ownLanes(m:number):{centres:readonly number[];edgeM:number}{
    const width=this.route.sample(m).width;
    return this.route.twoWayAt(m)?{centres:twoWayLaneCentres(width,eastHasExtra(this.route,m)).ours,edgeM:undividedSection(width).pavedRightM}:{centres:carriagewayLayout(width).laneCentresM,edgeM:crossSection(width).pavedRightM};
  }
  private guard(state:WorldActorsState,context:PhysicalAgentContext,model:WorldActorModel,m:number,offsetM:number,turnRad:number,untilS:number):WorldGroundActor|null{
    const lanes=this.lanes(context.routeMetadata),lane=lanes.find(item=>item.direction===1&&item.carriageway!=='opposite');if(!lane)return null;
    const actor=this.createGround(state,model,`police-${state.serial+1}`,lane,m,context.routeMetadata,0,undefined,offsetM);if(!actor)return null;
    if(context.hasPromotionCoverage&&!context.hasPromotionCoverage(actor.vehicle,m,true)){this.withdrawSpawn(state,actor);return null;}
    state.serial++;delete actor.parked;delete actor.boardingS;
    actor.status='responding';actor.emergencyLights=true;actor.targetSpeedMps=0;actor.post={offsetM,untilS};actor.chase=beginChase(actor.id,this.campaign!.pursuit.difficulty,state.elapsedS,'report');
    if(turnRad){actor.vehicle.heading=angle(actor.vehicle.heading+turnRad);if(actor.vehicle.rotation)actor.vehicle.rotation=turnRotation(actor.vehicle.rotation,turnRad);}
    return actor;
  }
  /** A heavy vehicle in every lane but one; on a two-way road across this side only, with the other side as the way round. */
  private placeBlockade(state:WorldActorsState,context:PhysicalAgentContext,m:number,level:ResponseLevel):boolean{
    const {centres,edgeM}=this.ownLanes(m),n=centres.length,open=n>1?openLane(n,random(state)):-1,untilS=state.elapsedS+BLOCKADE.spareS;
    let placed=0;
    for(let i=0;i<n;i++){
      if(i===open)continue;
      const model=blockadeModel(level,random(state))!,def=getVehicleDefinition(MODEL_IDS[model]);
      // Turned as far as its lane allows, so that the open lane stays clear and it can drive off again.
      if(this.guard(state,context,model,m+placed*7,centres[i]!,crosswiseRad(def.lengthM,def.widthM,3.5)*(placed%2?-1:1),untilS))placed++;
    }
    if(!placed)return false;
    // The racers are waved through the open lane one after another (their speeds are set in step).
    if(open>=0)state.passage={station:m,offset:centres[open]!,expires:untilS};
    const car=getVehicleDefinition('police-sedan');
    this.guard(state,context,'police-sedan',m+placed*7+16,edgeM-car.widthM/2-.35,0,untilS);
    record(state,null,'dispatch',`A blockade was set up out of sight, ${n>1?'one lane left open':'the other side of the road left open'}.`,'police-blockade');
    return true;
  }
  /** A strip over one lane, with the car of those who laid it on the shoulder beyond. */
  private layStrip(state:WorldActorsState,context:PhysicalAgentContext,m:number):boolean{
    const {centres,edgeM}=this.ownLanes(m),car=getVehicleDefinition('police-interceptor'),offset=centres[Math.min(centres.length-1,Math.floor(random(state)*centres.length))]!;
    if(!this.guard(state,context,'police-interceptor',m+18,edgeM-car.widthM/2-.35,0,state.elapsedS+STRIP.lastS))return false;
    state.strip=stripPlace(this.route.sample(m),m,offset,ROAD_SURFACE_RISE_M+levelBeside(this.route,m,offset,this.route.sample(m).heading,this.route.sample(m).width,1),state.elapsedS+STRIP.lastS);
    record(state,null,'dispatch','A spike strip was laid out of sight over one lane.','police-strip');
    return true;
  }
  /** Takes back a car that was never on the road. */
  private withdrawSpawn(state:WorldActorsState,actor:WorldGroundActor):void{
    this.coordinator.unregisterActor(actor.id);this.registered.delete(actor.id);state.ground=state.ground.filter(other=>other!==actor);state.history=state.history.filter(entry=>entry.id!==actor.id);
  }
  /** A unit called in is already on its way when it comes into the area: at the speed its own car and the next bends allow. */
  private arrivalMps(progressM:number,offsetM:number,quarryMps:number,limitMps:number,topMps:number):number{
    let bend=1e-5;for(let d=0;d<200;d+=20){const a=this.route.sample(clamp(progressM+d,0,this.route.length)),b=this.route.sample(clamp(progressM+d+10,0,this.route.length));bend=Math.max(bend,Math.abs(angle(b.heading-a.heading))/10);}
    // From behind it has been gaining for a while already; in front it is waiting for the car to come.
    return offsetM<0?Math.max(limitMps,Math.min(quarryMps+22,topMps*.85,Math.sqrt(4/bend))):Math.min(limitMps,topMps*.8,Math.max(8,quarryMps*.4));
  }
  speedNotice:string|null=null;
  private readonly nextTurnCheck=new WeakMap<WorldGroundActor,number>();
  private readonly lastApproach=new WeakMap<WorldGroundActor,number>();
  private readonly beforeChecks=new Map<string,{m:number;speed:number}>();
  private beforeM=0;
  private beforeMps=0;
  private looks=0;
  beforePhysics(campaign:CampaignState,context:PhysicalAgentContext):void {
    if(this.preparedAt!==null)throw new Error('World actors already prepared');
    const state=this.attach(campaign);state.elapsedS=campaign.elapsedS;
    const trafficIds=new Set(campaign.traffic.agents.map(item=>item.id)),divided=isDividedLaneGraph(this.lanes(context.routeMetadata));
    const body=this.coordinator.physics.state,projection=this.route.project(body.position.x,body.position.z,context.playerProgressM,350);
    this.beforeChecks.clear();
    this.coordinator.pullOvers.clear();
    if(state.ground.some(a=>a.parked)){
      for(const a of state.ground)if(a.kind==='civilian'&&a.direction>0)this.beforeChecks.set(a.id,{m:a.progressM,speed:a.vehicle.speedMps});
      for(const r of campaign.rivals)if(r.status==='racing')this.beforeChecks.set(r.id,{m:r.progressM,speed:r.speedMps});
    }
    this.beforeM=projection.chainage;
    this.beforeMps=Math.abs(body.speedMps);
    const called=hasPolice(campaign)&&campaign.pursuit.requestedGroundUnits>0;
    // Units drive to where the police have the player, not to where the player is. The call itself gives a first position.
    if(called||state.ground.some(a=>a.noticed))state.contact??={progressM:projection.chainage,lateralM:projection.lateral,speedMps:Math.max(0,body.speedMps),ageS:0};else delete state.contact;
    const estimate=state.contact?contactEstimate(state.contact):null;
    // While somebody has eyes on the player the position is current; afterwards it is the last one carried forward.
    const player:Quarry=estimate&&!estimate.fresh?{id:'player',progressM:clamp(estimate.progressM,0,this.route.length),lateralM:estimate.lateralM,speedMps:estimate.speedMps,inSight:false}
      :{id:'player',progressM:projection.chainage,lateralM:projection.lateral,speedMps:Math.max(0,body.speedMps),inSight:true};
    const level=responseLevel(campaign.pursuit.heat),difficulty=campaign.pursuit.difficulty;
    this.grip=context.environment?.grip??1;
    this.setTraps(campaign,state,context,player,called?level:0);
    const pass=state.passage;
    if(pass&&(state.elapsedS>pass.expires||!called))delete state.passage;
    else if(pass)for(const r of campaign.rivals){
      const distance=pass.station-r.progressM;
      if(r.status!=='racing'||distance< -50||distance>warningDistance(r.speedMps,this.grip)+120)continue;
      const current=this.coordinator.obstacles.find(o=>o.id===r.id)?.laneOffsetM??pass.offset;
      const unsafe=this.coordinator.obstacles.some(o=>o.id!==r.id&&Math.abs(o.progressM-r.progressM)<14&&Math.abs(o.laneOffsetM-pass.offset)<2.3);
      const change=clamp(pass.offset-current,-1.8,1.8);
      this.coordinator.pullOvers.set(r.id,{offset:unsafe?current:current+change,speedMps:fieldSpeed(distance,this.grip,unsafe&&Math.abs(change)>1)});
    }
    const units=state.ground.filter(actor=>actor.kind==='police'&&actor.status==='responding'&&actor.direction>0&&actor.quarryId===undefined&&!actor.post&&!actor.vehicle.destroyed);
    const lanesHere=this.route.twoWayAt(player.progressM)?twoWayLaneCentres(this.route.sample(player.progressM).width,eastHasExtra(this.route,player.progressM)).ours.length:carriagewayLayout(this.route.sample(player.progressM).width).lanes;
    const roles=assignParts(units.map(actor=>({id:actor.id,gapM:player.progressM-actor.progressM,rider:actor.model==='police-motorcycle',heavy:isHeavy(actor.model),inLane:Math.abs(actor.laneOffsetM-player.lateralM)<1.6})),
      player.inSight?blockingUnits(difficulty,level,lanesHere):0,player.inSight&&lanesHere>1&&player.speedMps<45&&difficulty!=='relaxed',player.speedMps);
    const sirens=state.ground.filter(actor=>actor.emergencyLights&&this.coordinator.states.has(actor.id)&&
      ((actor.kind==='police'&&actor.status==='responding')||(actor.crew&&actor.vehicle.speedMps>3)));
    // Other road users as the route followers see them, for civilians deciding whether a lane is clear.
    const closures=context.routeMetadata.laneClosures,scenes=!!closures?.obstacles(context.playerProgressM).length;
    const snapshot=divided||scenes?this.obstacleSnapshot(campaign,context,projection):[];
    if(scenes)this.takeTurns(campaign,closures!,snapshot,context.playerProgressM,state.elapsedS);
    this.looks++;
    for(const actor of [...state.ground]) {
      const separation=distance(actor.vehicle.position,this.coordinator.physics.state.position);
      const car=actor.vehicle;
      if((actor.crew||actor.incident||actor.post||actor.kind==='police'&&(actor.emergencyLights||car.outside))&&
        !actor.crew?.boarded&&!actor.incident?.clear&&!car.carriedBy&&Math.abs(car.speedMps)<.35&&!actor.boardingS&&(car.outside||this.getsOut(state,actor))){
        const length=getVehicleDefinition(car.definitionId).lengthM+2;
        this.callBack(actor,length);
        const t=car.crewTime=(car.crewTime??0)+VEHICLE_FIXED_DT;
        car.doorAngle=doorSwing(t,length);car.outside=excursion(t,length)>0;
      }else if(car.crewTime!==undefined){
        // Pushed off its spot while they were out: they are back aboard. Starting the whole walk again where it comes to rest kept the tow truck waiting.
        if(actor.crew?.route&&car.crewTime>1)actor.crew.boarded=true;
        delete car.crewTime;delete car.doorAngle;delete car.outside;
      }
      if(actor.crew){
        const {time,slot}=actor.crew,age=state.elapsedS-time;
        this.limitToShoulder(actor,context);
        const job=state.ground.find(t=>t.id===actor.crew?.job);
        actor.vehicle.rearOpen=!actor.crew.boarded&&job?.incident&&!job.incident.clear&&Math.abs(actor.vehicle.speedMps)<.35?
          Math.min(1,(actor.vehicle.rearOpen??0)+VEHICLE_FIXED_DT):Math.max(0,(actor.vehicle.rearOpen??0)-VEHICLE_FIXED_DT);
        if(slot<3&&car.crewTime!==undefined&&!car.destroyed){
          const def=getVehicleDefinition(car.definitionId),time=car.crewTime;
          if(!actor.crew.route&&time<1&&job?.incident&&!job.incident.clear&&!job.vehicle.carriedBy&&
            !job.incident.anchor&&!job.incident.recovery?.work&&Math.abs(job.vehicle.speedMps)<1&&
            Math.abs(job.progressM-actor.progressM)<58&&!(slot!==1&&state.ground.some(a=>a.crew?.slot===1&&a.crew.job===job.id&&(a.crew.boarded||(a.vehicle.crewTime??0)>25)))){
              // Whoever comes when the medics are nearly done stays by their own vehicle, so that the wreck can go.
            const at=job.vehicle.position,base=car.position;
            actor.crew.route=assignment(at.x-base.x,at.y-base.y+def.cogHeightM-getVehicleDefinition(job.vehicle.definitionId).cogHeightM,
              at.z-base.z,car.heading,def.widthM,def.lengthM);
          }
          if(actor.crew.route){
            const end=crewWalk(this.walk,actor.crew.route,time,def.widthM,def.lengthM);
            if(job?.incident&&time<end){
              const clear=clearanceTime(actor.crew.route,def.widthM,def.lengthM);
              // A short renewable hold expires even if a responder is hit, removed or unloaded.
              if(time<clear)job.incident.crewUntilS=state.elapsedS+.45;
            }
            car.outside=time>1&&time<end;
            car.doorAngle=doorSwing(Math.min(time,end+1-time),1000);
            car.rearOpen=Math.max(0,Math.min(1,(end-time-1)*1.2,time-.25));
            if(time<end+1.1){actor.targetSpeedMps=0;actor.emergencyLights=true;continue}
            actor.crew.boarded=true;car.rearOpen=0;car.doorAngle=0;car.outside=false;
          }
        }
        if(actor.vehicle.destroyed){
          if(job?.vehicle.carriedBy===actor.id){
            delete job.vehicle.carriedBy;
            this.coordinator.physics.wakeAgent(job.id);
          }
          if(job?.incident)job.incident.sent&=~(1<<slot);
          this.retire(state,actor);continue;
        }
        if(job?.incident && job.vehicle.carriedBy===actor.id){
          const v=actor.vehicle,w=job.vehicle,truck=getVehicleDefinition(v.definitionId),load=getVehicleDefinition(w.definitionId);
          // The bed tilts, the winch draws the wreck on from behind, the bed comes level again.
          actor.targetSpeedMps=(v.loading??0)<1?0:12;
          actor.emergencyLights=true;
          this.coordinator.physics.coastAgent(job.id);
          const sin=Math.sin(v.heading),cos=Math.cos(v.heading);
          const dx=w.position.x-v.position.x,dz=w.position.z-v.position.z;
          const start=actor.crew.pickup??={x:dx*cos-dz*sin,z:dx*sin+dz*cos,heading:w.heading,side:dx*cos-dz*sin<0?-1:1};
          const t=v.loading=Math.min(1,(v.loading??0)+VEHICLE_FIXED_DT/loadSeconds(start));
          towPath(start,t,load.lengthM,load.widthM,this.loadPoint);
          const {x,z}=this.loadPoint,grade=loadGrade(v.rotation),projected=z*Math.cos(grade);
          w.position.x=v.position.x+cos*x+sin*projected;
          w.position.z=v.position.z-sin*x+cos*projected;
          const rise=Math.max(0,(t-.72)/.28),height=TOW.bedM*rise;
          w.position.y=v.position.y+z*Math.sin(grade)-truck.cogHeightM+load.cogHeightM+height;
          const yaw=Math.atan2(Math.sin(v.heading-start.heading),Math.cos(v.heading-start.heading));
          w.heading=start.heading+yaw*Math.min(1,t/.7);
          const pitch=-grade/2-.14*Math.sin(rise*Math.PI),half=w.heading/2;
          if(t===1){
            this.coordinator.physics.secureLoad(actor.id,w,-z,TOW.bedM);
            const lane=this.lanes(context.routeMetadata).find(l=>l.id===actor.lane);
            if(lane)this.rejoin(actor,this.laneOffset(lane,context.routeMetadata,actor.progressM),12);
          }
          job.progressM=clamp(actor.progressM+z*actor.direction,0,this.route.length);
          const q=w.rotation??={x:0,y:0,z:0,w:1};
          q.x=Math.cos(half)*Math.sin(pitch);q.y=Math.sin(half)*Math.cos(pitch);
          q.z=-Math.sin(half)*Math.sin(pitch);q.w=Math.cos(half)*Math.cos(pitch);
          w.speedMps=v.speedMps;
          if(t===1&&separation>this.options.visibleRadiusM+15){
            this.retire(state,job);retireTrafficAgent(campaign.traffic,job.id);this.retire(state,actor);
          }
          continue;
        }
        if(!job?.incident||job.incident.clear){
          // The work is done: back into its lane when nobody is coming, past what still stands on the shoulder.
          const lane=this.lanes(context.routeMetadata).find(l=>l.id===actor.lane);
          actor.crew.hooked=false;
          actor.emergencyLights=this.rejoin(actor,lane?this.laneOffset(lane,context.routeMetadata,actor.progressM):actor.laneOffsetM,22);
          if(separation>this.options.visibleRadiusM||hasLeft(actor.progressM,actor.direction,this.route.length))this.retire(state,actor);
          continue;
        }
        const tow=slot===3;
        const front=tow&&!actor.crew.hooked&&this.roomAhead(actor,job,context.routeMetadata);
        const stand=(job.progressM-actor.progressM)*actor.direction+(front?TOW.aheadM:tow?-10:slot===1?-20:slot===2?-33:-46);
        // Not over on the shoulder yet: a little farther on, so that nobody stops with half the vehicle in the lane.
        const edgeM=actor.laneLimitsM?.[actor.direction===1?1:0],gap=tow&&!front||edgeM===undefined||stand>(front?12:60)?stand:front?stand+Math.min(9,Math.max(0,Math.abs(actor.laneOffsetM-edgeM)-.2)*9):stand+Math.min(slot===1?6:20,Math.max(0,Math.abs(actor.laneOffsetM-edgeM)-.4)*7);
        const busy=(job.incident.crewUntilS??0)>state.elapsedS;
        if(tow&&busy&&!front){
          actor.crew.hooked=false;
          actor.emergencyLights=true;
          actor.targetSpeedMps=responseSpeed(gap-5);
          // Behind the wreck, in its lane: the open one is for the traffic.
          const lane=this.crewLane(actor,context.routeMetadata,gap);
          if(lane)actor.laneOffsetM=easeLateral(actor.laneOffsetM,this.laneOffset(lane,context.routeMetadata,actor.progressM),Math.abs(actor.vehicle.speedMps),VEHICLE_FIXED_DT);
          continue;
        }
        if(tow&&!busy&&age>22&&!job.incident.recovery?.work){
          const v=actor.vehicle,w=job.vehicle;
          const dx=v.position.x-w.position.x,dz=v.position.z-w.position.z;
          const span=Math.hypot(dx,dz),slack=(getVehicleDefinition(v.definitionId).lengthM+getVehicleDefinition(w.definitionId).lengthM)*.5+1.5;
          if(span<slack+(front?TOW.cableM:11)&&(!front||gap<6)&&Math.abs(v.position.y-w.position.y)<3&&Math.abs(v.speedMps)<3)actor.crew.hooked=true;
          if(job.incident.anchor)actor.crew.hooked=false;
          if(actor.crew.hooked&&span<slack+TOW.cableM+4){
            if(getVehicleDefinition(w.definitionId).lengthM<=TOW.longestM&&Math.abs(w.speedMps)<1){
              w.carriedBy=actor.id;actor.targetSpeedMps=0;continue;
            }
            actor.targetSpeedMps=4;
            actor.emergencyLights=true;
            if(actor.laneLimitsM)actor.laneOffsetM=actor.laneLimitsM[actor.direction===1?1:0];
            this.coordinator.physics.pullCable(actor.id,job.id,slack);
            continue;
          }
          actor.crew.hooked=false;
        }
        actor.emergencyLights=true;
        actor.targetSpeedMps=Math.min(responseSpeed(gap),getVehicleDefinition(actor.vehicle.definitionId).stockTopSpeedMps);
        if(front){
          // Past the wreck in the lane beside it, then over to the shoulder in front of it, where the bed is drawn up to it.
          const past=gap<TOW.aheadM-TOW.clearM;
          if(gap<110)actor.targetSpeedMps=Math.min(actor.targetSpeedMps,past?5:9);
          const lane=this.crewLane(actor,context.routeMetadata,gap),goal=past?actor.laneLimitsM?.[actor.direction===1?1:0]:lane&&this.laneOffset(lane,context.routeMetadata,actor.progressM);
          if(goal!==undefined){const step=clamp(Math.abs(actor.vehicle.speedMps)*.35,.6,2.4)*VEHICLE_FIXED_DT;actor.laneOffsetM+=clamp(goal-actor.laneOffsetM,-step,step);}
        }else if(this.parkedBefore(actor,gap)){
          // Whoever stands on the shoulder short of the scene is passed in the lane, slowly.
          actor.targetSpeedMps=Math.min(actor.targetSpeedMps,gap<140?10:Infinity);
          const lane=this.crewLane(actor,context.routeMetadata,gap);
          if(lane)actor.laneOffsetM=easeLateral(actor.laneOffsetM,this.laneOffset(lane,context.routeMetadata,actor.progressM),Math.abs(actor.vehicle.speedMps),VEHICLE_FIXED_DT);
        }else if(gap<90||this.jamAhead(actor)){
          const road=trafficRoad(this.route,actor.progressM,actor.direction);
          const edge=actor.laneLimitsM?.[actor.direction===1?1:0]??actor.direction*(road.width/2-getVehicleDefinition(actor.vehicle.definitionId).widthM/2-.2);
          const step=clamp(Math.abs(actor.vehicle.speedMps)*.25,.6,2.4)*VEHICLE_FIXED_DT;
          actor.laneOffsetM+=clamp(edge-actor.laneOffsetM,-step,step);
        }else{
          // On its way it keeps to the lane: the shoulder is where the others pull over for it.
          const lane=this.crewLane(actor,context.routeMetadata,gap);
          if(lane)actor.laneOffsetM=easeLateral(actor.laneOffsetM,this.laneOffset(lane,context.routeMetadata,actor.progressM),Math.abs(actor.vehicle.speedMps),VEHICLE_FIXED_DT);
        }
        continue;
      }
      if(actor.kind==='civilian'&&actor.incident){
        if(actor.vehicle.carriedBy){
          if(state.ground.some(a=>a.id===actor.vehicle.carriedBy))continue;
          delete actor.vehicle.carriedBy;this.coordinator.physics.wakeAgent(actor.id);
        }
        const incident=actor.incident,age=state.elapsedS-incident.time;
        const road=trafficRoad(this.route,actor.progressM,actor.direction),v=actor.vehicle,def=getVehicleDefinition(v.definitionId);
        const c=Math.cos(road.heading),sn=Math.sin(road.heading);
        const offset=(v.position.x-road.x)*c-(v.position.z-road.z)*sn;
        const lane=this.limitToShoulder(actor,context);
        const centre=lane?this.laneOffset(lane,context.routeMetadata,actor.progressM):actor.direction*1.8;
        const space=clearance(offset,actor.direction,def.widthM,def.lengthM,v.heading-road.heading,centre);
        const hooked=state.ground.some(a=>a.crew?.hooked&&a.crew.job===actor.id);
        // Its hazard lights are drawn for the incident; a beacon is for those who come to help.
        actor.emergencyLights=false;
        if(state.ground.some(a=>a.crew?.job===actor.id&&Math.abs(a.progressM-actor.progressM)<110&&Math.abs(a.vehicle.speedMps)<1))incident.worked=(incident.worked??0)+VEHICLE_FIXED_DT;
        const attended=(incident.crewUntilS??0)>state.elapsedS;
        // A wreck stays a scene until the tow truck on its way has taken it.
        const awaited=age<NOBODY_CAME_S&&state.ground.some(a=>a.crew?.slot===3&&a.crew.job===actor.id&&!a.vehicle.destroyed);
        incident.clear=!attended&&!awaited&&!incident.recovery?.work&&space>=0&&Math.hypot(v.speedMps,v.lateralSpeedMps)<1&&sceneOver(incident,age,v.damage.structure);
        if(incident.clear){
          actor.targetSpeedMps=0;
          if(separation>this.options.visibleRadiusM){
            this.retire(state,actor);retireTrafficAgent(campaign.traffic,actor.id);
          }else if(!v.destroyed&&v.damage.structure<=DRIVES_ON&&(incident.worked??0)>0&&!state.ground.some(a=>a.crew?.job===actor.id&&a.vehicle.outside)){
            // The police have what they need, everybody is back in: this driver signals and pulls out again.
            delete actor.incident;keepLaneLimits(actor,undefined);actor.emergencyLights=false;
            actor.departS=state.elapsedS+4;
          }
          continue;
        }
        if(attended){actor.targetSpeedMps=0;}
        // Blocked road access triggers a winch, then protected on-site salvage.
        else if(space<0&&age>(hooked?85:55)&&!(awaited&&def.lengthM<=TOW.longestM)||incident.anchor||incident.recovery){
          const work=recoveryStep(incident,space,VEHICLE_FIXED_DT);
          if(work>0){
            // No through path even with redirected pulls. Break down the
            // immobilised vehicle in place behind the recovery screens.
            actor.targetSpeedMps=0;
            delete incident.anchor;
            for(const crew of state.ground)if(crew.crew?.job===actor.id)crew.crew.hooked=false;
            if(work>=SALVAGE_SECONDS){
              this.retire(state,actor,'On-site recovery completed after blocked winch approaches.');
              retireTrafficAgent(campaign.traffic,actor.id);
            }
            continue;
          }
          const reach=offset+actor.direction*Math.max(0,1.15-space);
          const anchor=incident.anchor??={x:0,y:0,z:0};
          anchor.x=road.x+c*reach;anchor.z=road.z-sn*reach;anchor.y=v.position.y;
          actor.targetSpeedMps=0;
          if(!this.coordinator.physics.pullToShoulder(actor.id,anchor)&&!this.coordinator.states.has(actor.id)){
            // Far simulation has no rigid body. Progress along the same cable.
            const step=Math.min(1.5*VEHICLE_FIXED_DT,Math.abs(reach-offset))*actor.direction;
            v.position.x+=c*step;v.position.z-=sn*step;actor.laneOffsetM=offset+step;
            v.speedMps=0;v.lateralSpeedMps=0;
          }
        }else if(hooked)actor.targetSpeedMps=0;
        else actor.targetSpeedMps=!actor.vehicle.destroyed&&pullsOver(age,v.damage.structure,space)?PULL_OVER.speedMps:0;
        const outside=actor.laneLimitsM?.[actor.direction===1?1:0]??actor.laneOffsetM;
        actor.laneOffsetM=easeLateral(actor.laneOffsetM,outside,Math.abs(actor.vehicle.speedMps),VEHICLE_FIXED_DT);
        if(state.elapsedS>=incident.next){
          incident.next=state.elapsedS+2;
          const attempt=Math.floor(age/2);
          const approach=attempt%2&&this.route.twoWayAt(actor.progressM)?this.lanes(context.routeMetadata).find(l=>l.direction===-actor.direction&&this.laneAvailable(l,actor.progressM))??lane:lane;
          const source=approach?approachStation(actor.progressM,approach.direction,this.options.spawnRadiusM,attempt):0;
          if(approach&&source>10&&source<context.routeMetadata.availableLengthM-10&&Math.abs(source-player.progressM)>this.options.visibleRadiusM){
            for(let slot=0;slot<responders.length;slot++){
              if((incident.sent&(1<<slot))||age<arrivalDelay(slot,actor.vehicle.damage.structure))continue;
              const unit=this.createGround(state,responders[slot],'aid-'+(++state.serial),approach,source,context.routeMetadata,24);
              if(unit){unit.crew={job:actor.id,time:incident.time,station:incident.station,slot};incident.sent|=1<<slot;}
              break;
            }
          }
        }
        continue;
      }
      const noSource=actor.kind==='civilian'&&!trafficIds.has(actor.id);
      if((noSource||actor.kind==='police'||actor.status==='withdrawing'||actor.status==='disabled')&&separation>(actor.kind==='police'&&actor.status==='withdrawing'?1500:this.options.retirementRadiusM)){this.retire(state,actor);continue;}
      if(actor.kind==='civilian'&&actor.status!=='disabled'&&hasLeft(actor.progressM,actor.direction,this.route.length)){this.retire(state,actor,'Drove on past the end of the route.');retireTrafficAgent(campaign.traffic,actor.id);continue;}
      // It waited for a body as long as it was out of sight; the player is nearly there now, and it can no longer turn up.
      if(actor.kind==='civilian'&&separation<this.options.visibleRadiusM-40&&this.coordinator.isUnseen(actor.id)){this.retire(state,actor,'No place for this unseen vehicle before it would have come into view.');retireTrafficAgent(campaign.traffic,actor.id);continue;}
      if(actor.kind!=='police'||separation>=this.options.visibleRadiusM-20||!this.coordinator.isUnseen(actor.id))this.bodiless.delete(actor);
      else if(!this.bodiless.has(actor))this.bodiless.set(actor,state.elapsedS);
      // The road under a unit can be missing for a moment while it loads. Without one for longer it will not turn up, and another is sent.
      else if(state.elapsedS-this.bodiless.get(actor)!>4){this.retire(state,actor,'No road was loaded under this unseen unit before it would have come into view.');continue;}
      if(actor.vehicle.destroyed||(actor.vehicle.fuelL<=0&&actor.vehicle.batteryKwh<=0&&Math.abs(actor.vehicle.speedMps)<.3)){
        if(actor.status!=='disabled')record(state,actor,'disabled','Vehicle remains in place after damage or depleted energy.');actor.status='disabled';actor.targetSpeedMps=0;actor.emergencyLights=false;
        delete actor.turn;
      } else if(actor.kind==='police'){
        const old=actor.status;
        if(actor.quarryId!==undefined)this.stepRivalChase(campaign,state,actor,called,separation,closures);
        const mine=actor.quarryId===undefined;
        const level=campaign.pursuit.difficulty,seen=this.sight.get(actor.id)===true,now=state.elapsedS;
        const lost=mine&&actor.direction>0&&called&&leftBehind(player.progressM-actor.progressM,player.speedMps,actor.vehicle.speedMps,getVehicleDefinition(actor.vehicle.definitionId).stockTopSpeedMps);
        if(mine){
          if(actor.status==='responding'){
            const chase=actor.chase??=beginChase(actor.id,level,now,'report');
            const passed=actor.direction<0&&player.progressM>actor.progressM+18;
            // At high closing speeds the reaction alone can consume 200 m. Look
            // for a clear turn after reacting, without probing the whole road every tick.
            if(passed&&!actor.turn&&this.coordinator.states.has(actor.id)&&now>=(this.nextTurnCheck.get(actor)??0)){
              this.nextTurnCheck.set(actor,now+.2);
              if(!closures?.covers(actor.progressM,160)&&(context.environment?.grip??1)>.75&&actor.vehicle.speedMps<32&&
                canTurn(this.route,actor.progressM,actor.id,this.obstacleSnapshot(campaign,context)))actor.turn='slow';
            }
            if(!called||lost||giveUp(chase,level,now,seen,player.progressM-actor.progressM,actor.vehicle.damage.structure)||
                (actor.direction<0&&!actor.turn&&passed&&now-chase.beganS>6)){
              actor.status='withdrawing';actor.restUntilS=now+20+15*unitHash(actor.id);
              delete actor.chase;delete actor.noticed;delete actor.reactS;
            }
          }else if(now>=(actor.restUntilS??0)&&hasPolice(campaign)){
            actor.status='patrolling';
            if((called||actor.noticed)&&campaign.pursuit.stage!=='caught'){
              actor.reactS=(actor.reactS??(called&&player.speedMps<25?1.2:reaction(actor.id,level,!!actor.noticed)))-VEHICLE_FIXED_DT;
              if(actor.reactS<=0){
                actor.chase=beginChase(actor.id,level,now,actor.noticed??'report');
                delete actor.reactS;delete actor.noticed;actor.status='responding';
                record(state,actor,'dispatch','The driver answered the call and switched the lights on.');
              }
            }else delete actor.reactS;
          }
        }
        if(actor.turn)advanceTurn(actor,this.route);
        if(old!==actor.status&&actor.status==='withdrawing')record(state,actor,'withdrawing',lost?'The car got away from this unit; one further along takes over.':'Fictional response ended; the existing vehicle continues away.');
        actor.emergencyLights=actor.status==='responding';
        if(actor.emergencyLights&&actor.parked){delete actor.parked;actor.pullingOut=true;}
        const rival=actor.quarryId===undefined?undefined:this.otherDriver(campaign,state,actor.quarryId);
        if(actor.status==='responding'&&actor.direction>0)this.pursue(actor,state,rival?{id:rival.id,progressM:rival.progressM,lateralM:this.coordinator.obstacles.find(item=>item.id===rival.id)?.laneOffsetM??0,speedMps:Math.max(0,rival.speedMps),inSight:true}:player,rival?{role:'tail',rank:0}:roles.get(actor.id)??{role:'support',rank:2},separation,closures);
        else this.patrol(actor,closures,snapshot,context.routeMetadata);
        if(campaign.pursuit.stage==='caught'||actor.vehicle.outside&&!actor.crew)actor.targetSpeedMps=0;
      }
      if(actor.departS!==undefined&&actor.status==='cruising'){
        actor.targetSpeedMps=0;
        if(state.elapsedS<actor.departS)continue;
        this.signalling.set(actor.id,{side:'left',untilS:state.elapsedS+3});
        if(state.elapsedS<actor.departS+1.6||this.coordinator.obstacles.some(o=>o.id!==actor.id&&o.direction===actor.direction&&
          Math.abs(o.laneOffsetM-actor.laneOffsetM)<4.8&&
          !mergeRoom(Math.abs(o.progressM-actor.progressM),(o.progressM-actor.progressM)*actor.direction<0?o.speedMps:0,actor.profile?.care??.5)))continue;
        this.laneDrift.set(actor.id,actor.laneOffsetM);delete actor.departS;
      }
      // Ordinary traffic looks at its lane thirty times a second, a quarter of the cars at each step.
      if(actor.kind==='civilian'&&this.laneDrift.has(actor.id)&&(this.looks+looksAt(actor.id))%CIVILIAN_LOOK_STEPS)continue;
      let lane=this.lanes(context.routeMetadata).find(item=>item.id===actor.lane);
      if(actor.kind==='civilian'&&actor.status==='cruising')actor.targetSpeedMps=actor.initialTargetSpeedMps;
      if(!lane||lane.direction!==actor.direction){
        // The player has come from a divided highway onto a two-way road, or back: the lanes are other ones now. A car on
        // the new kind of road takes its direction's lane there; one still on the old kind drives on as it was.
        lane=this.lanes(context.routeMetadata).find(item=>item.direction===actor.direction&&item.carriageway!=='opposite');
        if(!lane||divided===twoWayGraph(this.route, actor.progressM))continue;
        actor.lane=lane.id;
      }
      if((divided||twoWayGraph(this.route, actor.progressM))&&actor.kind==='civilian'){
        // Keep to the same lane through tapers, where the carriageway width (and the other carriageway's position) changes.
        const def=getVehicleDefinition(actor.vehicle.definitionId),ahead=clamp(actor.progressM+actor.direction*25,0,this.route.length);
        // Realistic lane use on a divided highway: pass a slower vehicle on the left when the lane is clear, move back
        // right once it can, signalling first, and drift across over about three seconds rather than jumping.
        if(divided&&lane.carriageway!=='opposite'&&actor.status==='cruising'&&!actor.yieldM){
          const next=this.laneChoice(actor,lane,context.routeMetadata,snapshot,state.elapsedS);
          if(next!==lane){actor.lane=next.id;lane=next;}
        }
        const goal=this.pastClosure(actor,this.laneOffset(lane,context.routeMetadata,ahead),closures,snapshot),last=this.laneDrift.get(actor.id),apart=!divided&&actor.direction<0&&this.route.dividedShare(ahead)>0,step=(crossesOver(this.route,actor.progressM,actor.direction,0)||apart?6:TRAFFIC_LANE_CHANGE_MPS)*VEHICLE_FIXED_DT*CIVILIAN_LOOK_STEPS;
        const base=last===undefined||actor.kind!=='civilian'?goal:last+clamp(goal-last,-step,step);
        actor.laneOffsetM=base;this.laneDrift.set(actor.id,base);
        if(apart)keepLaneLimits(actor,this.laneLimits({...lane,carriageway:'opposite'},ahead,def.widthM));
        else if(lane.carriageway!=='opposite'&&actor.status!=='disabled')this.giveWay(actor,base,ahead,def.widthM,closures?.covers(actor.progressM,250)?[]:sirens);
        if(lane.carriageway==='opposite'){
          keepLaneLimits(actor,this.laneLimits(lane,ahead,def.widthM));
          // Where the other carriageway is not modelled (tunnels) the unseen vehicle leaves the simulation.
          if(!this.laneAvailable(lane,actor.progressM)){
            if(separation>this.options.visibleRadiusM){this.retire(state,actor,'The other carriageway is not modelled here; the unseen vehicle left the simulation.');retireTrafficAgent(campaign.traffic,actor.id);continue;}
            actor.targetSpeedMps=0;
          } else if(actor.status!=='disabled')actor.targetSpeedMps=actor.initialTargetSpeedMps;
        }
      }
      if(actor.kind==='civilian'&&actor.status==='cruising'){
        queueLook(actor,state.ground,this.route,campaign.weather,state.elapsedS);
        if(divided&&actor.direction>0)this.backOut(actor,state.elapsedS);
        if((actor.profile?.care??0)>.32)for(const o of this.coordinator.obstacles){
          const gap=(o.progressM-actor.progressM)*actor.direction;
          if(o.direction!==actor.direction||gap<6||gap>38)continue;
          if(o.movingToM!==undefined&&Math.abs(o.movingToM-actor.laneOffsetM)<1.5)
            actor.targetSpeedMps=Math.min(actor.targetSpeedMps,Math.max(3,o.speedMps-1.8));
          if(o.speedMps<.6&&Math.abs(o.laneOffsetM-actor.laneOffsetM)<3.6)
            actor.targetSpeedMps=Math.min(actor.targetSpeedMps,Math.sqrt(18+gap*7));
        }
      }
      if(closures&&lane.carriageway!=='opposite'){
        const racing=actor.status==='responding',speed=Math.max(0,actor.vehicle.speedMps),stop=actor.status==='disabled'?undefined:closures.stopM(actor.progressM,actor.direction,speed,actor.laneOffsetM,racing&&actor.direction>0,this.coordinator.obstacles.find(item=>item.id===actor.id)?.laneOffsetM);
        if(stop===undefined)delete actor.stopM;else actor.stopM=stop;
        // Gently and in good time: far traffic (far-traffic.ts) follows its speed a little late, and too close to the line it would have to drive on.
        const easy=stop===undefined||racing?Infinity:Math.sqrt(2*CLOSURE_DRIVING.lineBrakeMps2*Math.max(0,(stop-actor.progressM)*actor.direction-2));
        // There is no way round the queue in the one open lane: a siren comes up behind it at a pace it can lose in time.
        const queue=racing&&actor.direction>0?closures.queueMps(actor.progressM,speed,actor.id,snapshot,'police'):Infinity;
        actor.targetSpeedMps=Math.min(actor.targetSpeedMps,easy,queue,closures.limitMps(actor.progressM,actor.direction,racing?'police':'civilian'));
      }
    }
    this.takeOver(campaign,state,context,false);
    const pursuit=campaign.pursuit;
    const active=state.ground.filter(a=>a.kind==='police'&&a.status==='responding'&&!a.quarryId).length;
    if(active){
      pursuit.heat=Math.max(25,pursuit.heat);pursuit.requestedGroundUnits=Math.max(1,pursuit.requestedGroundUnits);
    }else if(pursuit.activeUnits&&pursuit.stage!=='caught'){
      pursuit.heat=0;pursuit.requestedGroundUnits=0;pursuit.captureS=0;pursuit.helicopterRequested=false;
      const w=pursuit.wanted;
      if(w){w.offences=0;w.lastEvent='escaped';w.serial++;w.spotted=false;w.unseenS=0;}
    }
    if(active&&active<(pursuit.activeUnits??0)&&pursuit.wanted){pursuit.wanted.serial++;pursuit.wanted.lastEvent='withdrew';}
    pursuit.activeUnits=active;
    this.spawnPolice(campaign,state,context);
    this.previousProgress.clear();for(const actor of this.registered.values())this.previousProgress.set(actor.id,actor.progressM);
    this.preparedAt=this.coordinator.physics.state.elapsedS;
  }
  /** Traffic on the lane graph becomes a vehicle of its own here: anywhere before a new drive is first drawn, later only out of view. */
  openRoad(campaign:CampaignState,context:PhysicalAgentContext):void{
    this.takeOver(campaign,this.attach(campaign),context,true);
  }
  private takeOver(campaign:CampaignState,state:WorldActorsState,context:PhysicalAgentContext,opening:boolean):void{
    for(const traffic of campaign.traffic.agents){
      if(this.registered.has(traffic.id))continue;
      const lane=this.lanes(context.routeMetadata).find(item=>item.id===traffic.lane&&item.direction===traffic.direction);if(!lane||!this.laneAvailable(lane,traffic.progressM))continue;
      // Later traffic is converted once, out of view. Existing saved world actors never reconstruct their pose.
      if(!opening&&distance(trafficRoad(this.route,traffic.progressM,lane.direction),this.coordinator.physics.state.position)<this.options.visibleRadiusM+50)continue;
      const profile=driverProfile(campaign.seed,traffic.id);
      const m=traffic.progressM,road=trafficRoad(this.route,m,lane.direction);
      const park=profile.park&&lane.direction===1&&traffic.kind==='sedan'&&road.width>11&&
        (context.routeMetadata.roadSpeedAt?.(m)??lane.speedLimitMps)<18&&
        !context.routeMetadata.laneClosures?.covers(m,100)&&road.width/2-this.laneOffset(lane,context.routeMetadata,m)>3.6;
      const actor=this.createGround(state,traffic.kind,traffic.id,lane,m,context.routeMetadata,park?0:traffic.speedMps,traffic,park?road.width/2-1.2:undefined);
      if(actor){
        actor.profile=profile;actor.headwayS=profile.headway;
        const def=getVehicleDefinition(actor.vehicle.definitionId);
        const style=roadModels(def)[roadModelOf(def,actor.id,campaign.season)]?.id;
        actor.initialTargetSpeedMps*=profile.pace*(style==='coach'||style==='motorhome'||style==='camper'?.83:1);
        if(park){delete actor.parked;delete actor.boardingS;actor.departS=state.elapsedS+5+12*profile.patience;actor.targetSpeedMps=0}
      }
    }
  }
  /** Fictional pursuit driving for a unit on the player's carriageway (src/ai/police-driving.ts). It only
   * chooses a lane and a speed request; the shared tyre model, its own power and grip decide what it achieves. */
  private pursue(actor:WorldGroundActor,state:WorldActorsState,quarry:Quarry,part:{role:PoliceRole;rank:number},separationM:number,closures?:LaneClosures):void{
    const def=getVehicleDefinition(actor.vehicle.definitionId),speed=Math.max(0,actor.vehicle.speedMps),gap=quarry.progressM-actor.progressM,rider=actor.model==='police-motorcycle';
    const width=this.route.sample(actor.progressM).width,shared=closures?.sharedLaneM(actor.progressM,actor.laneOffsetM,true),centres=shared!==undefined?[shared]:this.route.twoWayAt(actor.progressM)?twoWayLaneCentres(width, eastHasExtra(this.route, actor.progressM)).ours:carriagewayLayout(width).laneCentresM;
    const obstacles=this.coordinator.obstacles,lateral=obstacles.find(item=>item.id===actor.id)?.laneOffsetM??actor.laneOffsetM;
    const quarryState=quarry.id==='player'?this.coordinator.physics.state:this.coordinator.states.get(quarry.id);
    const bumpers=(def.lengthM+(quarryState?getVehicleDefinition(quarryState.definitionId).lengthM:4.9))/2;
    const {throttle,cornerGripFraction,cornerLimitG,brakeGripFraction,previewMaxM}=DRIVING[this.campaign?.pursuit.difficulty??'balanced'];
    const grip={cornerGripFraction,cornerLimitG,brakeGripFraction,previewMaxM};
    actor.maxThrottle=throttle;actor.maxAccelerationMps2=6;keepLaneLimits(actor,shared===undefined?this.laneLimits(undefined,actor.progressM,def.widthM,true):undefined);Object.assign(actor,grip,{cornerLimitG:grip.cornerLimitG*(rider?.85:clamp(def.tyreGrip/1.08,1,1.2))});delete actor.parked;
    if(actor.boardingS){
      actor.boardingS-=VEHICLE_FIXED_DT;
      if(actor.boardingS<=0)delete actor.boardingS;
      actor.targetSpeedMps=0;return;
    }
    delete actor.backToM;
    if(actor.post){
      // On guard until the player has gone by, or nobody comes any more. An ordinary car then takes up the chase.
      if(state.elapsedS<actor.post.untilS&&gap<(isHeavy(actor.model)?BLOCKADE.passedM:bumpers+4)){actor.targetSpeedMps=0;actor.laneOffsetM=actor.post.offsetM;return;}
      delete actor.post;
    }
    // Vans and trucks don't race after anybody: once passed they clear the road and leave.
    if(isHeavy(actor.model)&&gap>BLOCKADE.passedM&&quarry.speedMps>def.stockTopSpeedMps*.8){actor.status='withdrawing';actor.restUntilS=state.elapsedS+600;delete actor.chase;delete actor.blockMps;}
    // Too far in front of a car that has stopped to back up to it: it drives on, and another comes from behind.
    if(quarry.id==='player'&&quarry.speedMps<1.5&&-gap>BACK_UP.fromM&&actor.chase&&state.elapsedS-actor.chase.beganS>12){actor.status='withdrawing';actor.restUntilS=state.elapsedS+600;delete actor.chase;delete actor.blockMps;delete actor.waits;}
    const difficulty=this.campaign?.pursuit.difficulty??'balanced',nearestTo=(offset:number)=>centres.reduce((best,centre)=>Math.abs(centre-offset)<Math.abs(best-offset)?centre:best,centres[0]!);
    const quarryWidth=quarryState?getVehicleDefinition(quarryState.definitionId).widthM:2;
    const plan={role:part.role,rank:part.rank,difficulty,gapM:gap,bumpersM:bumpers,speedMps:speed,quarryMps:quarry.speedMps,topMps:def.stockTopSpeedMps,patrolMps:actor.initialTargetSpeedMps,grip:this.grip,inSight:quarry.inSight,
      clear:Math.abs(lateral-quarry.lateralM)>(def.widthM+quarryWidth)/2+.45,rider,guided:this.airGuidance,dt:VEHICLE_FIXED_DT,...(actor.blockMps!==undefined?{blockMps:actor.blockMps}:{})};
    if(gap>0){delete actor.blockMps;delete actor.waits;actor.targetSpeedMps=behindMps(plan);}
    else {
      const front=aheadMps(plan);actor.targetSpeedMps=front.speedMps;
      if(front.blockMps===undefined)delete actor.blockMps;else actor.blockMps=front.blockMps;
      if(front.waits)actor.waits=true;else if(actor.waits){delete actor.waits;actor.pullingOut=true;}
      // The car has stopped behind it: it backs up and shuts it in from the front.
      if(quarry.inSight&&quarry.id==='player'&&quarry.speedMps<1.5&&!rider&&speed<1&&-gap<BACK_UP.fromM&&-gap>bumpers+BACK_UP.stopM&&!closures?.covers(actor.progressM,SCENE_CLEAR_M)&&
        !obstacles.some(o=>o.id!==actor.id&&o.id!==quarry.id&&o.progressM<actor.progressM&&o.progressM>quarry.progressM-4&&Math.abs(o.laneOffsetM-lateral)<(o.widthM+def.widthM)/2+.5))
        actor.backToM=quarry.progressM+bumpers+BACK_UP.stopM;
    }
    if(actor.pullingOut){
      const lane=centres[0]!;
      if(lateral<=lane+.3)delete actor.pullingOut;
      else if(obstacles.some(o=>o.id!==actor.id&&Math.abs(o.laneOffsetM-lane)<(o.widthM+def.widthM)/2+.4&&
        o.progressM<actor.progressM+8&&o.progressM>actor.progressM-8-Math.max(0,o.speedMps-speed)*2)){
        actor.targetSpeedMps=0;return;
      }
    }
    // Past roadworks and crashes there is often one lane, so a unit in front that slowed there would shut the road: it drives on and waits beyond.
    if(gap<=0&&closures?.covers(actor.progressM,SCENE_CLEAR_M))actor.targetSpeedMps=Math.max(actor.targetSpeedMps,SCENE_PASS_MPS);
    actor.headwayS=gap>0?TACTICS[difficulty].follow:1.25;
    const nearest=nearestTo,lane=centres.indexOf(nearest(quarry.lateralM));
    // Side by side with the player's lane: the left first, then the right.
    const beside=(rank:number)=>rank%2?centres[lane+1]??centres[lane-1]:centres[lane-1]??centres[lane+1];
    const chosen=this.laneGoals.get(actor.id),now=state.elapsedS;
    let goal=actor.laneOffsetM;
    if(actor.waits&&actor.laneLimitsM)goal=actor.laneLimitsM[1];
    // Level with the car a unit holds its lane instead of steering into its door.
    else if(Math.abs(gap)<15&&quarry.speedMps>3){this.laneGoals.delete(actor.id);if(plan.clear)goal=nearest(lateral);}
    else if(chosen&&now>=chosen.atS&&now-chosen.atS<.1-1e-9)goal=chosen.goalM;
    else {
      goal=centres[0]!;
      if(gap>0)goal=gap>260||!quarry.inSight?centres.at(-1)!:part.role==='wing'||part.role==='overtake'?beside(part.rank)??quarry.lateralM:quarry.lateralM;
      else if(part.role==='pace'){
        // In the player's lane or right beside it, while there is time to react to the move; after that it stays in its lane.
        const place=part.rank===0?quarry.lateralM:beside(part.rank)??nearest(lateral);
        goal=mayPaceLane(-gap,quarry.speedMps,speed)?place:holdsLane(-gap,quarry.speedMps,speed)?lateral:nearest(lateral);
      }
      else if(holdsLane(-gap,quarry.speedMps,speed))goal=lateral;
      if(gap>0&&isHeavy(actor.model))goal=centres[0]!;
      // Cautious units follow in lane. The other presets assess passes.
      if(difficulty==='relaxed')goal=gap>0?nearest(quarry.lateralM):nearest(lateral);
      else goal=pickLane({id:actor.id,progressM:actor.progressM,lateralM:lateral,speedMps:speed,widthM:def.widthM,lengthM:def.lengthM,goalM:goal,lanesM:rider?withGaps(centres):centres,...(speed<25&&actor.laneLimitsM?{shoulderM:actor.laneLimitsM[1]}:{}),
        horizonM:gap>0?Math.max(10,gap-bumpers-8):260,topMps:Math.min(def.stockTopSpeedMps,Math.max(actor.targetSpeedMps,quarry.speedMps)),quarryId:quarry.id},obstacles);
      this.laneGoals.set(actor.id,{goalM:goal,atS:now});
    }
    const s=actor.progressM+speed*.4,bend=Math.abs(angle(this.route.sample(clamp(s+10,0,this.route.length)).heading-this.route.sample(clamp(s-10,0,this.route.length)).heading))/20;
    actor.laneOffsetM=easeLateral(actor.laneOffsetM,goal,speed,VEHICLE_FIXED_DT*moveSpare(speed,bend));
    // Out of sight and without a body (no road surface is installed there): keep out of view behind the player
    // rather than drawing level unseen. It joins again, as a visible car, only from beyond the view distance.
    if(!this.coordinator.states.has(actor.id)&&quarry.id==='player'&&separationM<this.coordinator.options.promotionRadiusM){
      const player=Math.max(0,this.coordinator.physics.state.speedMps),hold=this.coordinator.options.visibleRadiusM+40;
      if(separationM<hold)actor.targetSpeedMps=gap>0?Math.min(actor.targetSpeedMps,player*.85):Math.min(def.stockTopSpeedMps,player*1.05);
      else if(gap>0)actor.targetSpeedMps=Math.min(actor.targetSpeedMps,player+4);
    }
  }
  /** Ordinary driving for a unit with nothing to do: patrol pace in the slow lane, or standing on the shoulder. */
  private patrol(actor:WorldGroundActor,closures:LaneClosures|undefined,snapshot:readonly RouteFollowerObstacle[],metadata:RouteMetadata):void{
    const def=getVehicleDefinition(actor.vehicle.definitionId),width=this.route.sample(actor.progressM).width,near=this.route.twoWayAt(actor.progressM);
    actor.headwayS=1.25;actor.maxAccelerationMps2=2.5;actor.maxThrottle=.75;for(const key of ['cornerGripFraction','cornerLimitG','brakeGripFraction','previewMaxM'] as const)delete actor[key];
    if(actor.parked||actor.boardingS){if(!actor.parked)delete actor.boardingS;actor.targetSpeedMps=0;keepLaneLimits(actor,this.laneLimits(undefined,actor.progressM,def.widthM,true));return;}
    actor.targetSpeedMps=actor.initialTargetSpeedMps;
    // A westbound patrol can enter a divided span after spawning on shared pavement.
    if(actor.direction<0&&twoWayGraph(this.route,actor.progressM)){
      const lane=this.lanes(metadata).find(item=>item.direction<0),ahead=Math.max(0,actor.progressM-25);
      if(lane){
        actor.laneOffsetM=this.laneOffset(lane,metadata,ahead);
        keepLaneLimits(actor,this.route.dividedShare(ahead)>0?this.laneLimits({...lane,carriageway:'opposite'},ahead,def.widthM):undefined);
        return;
      }
    }
    if(actor.direction<0||!(near||this.route.hasOppositeCarriageway(actor.progressM))){delete actor.laneLimitsM;return;}
    const centre=this.pastClosure(actor,near?twoWayLaneCentres(width, eastHasExtra(this.route, actor.progressM)).ours[0]!:carriagewayLayout(width).laneCentresM[0]!,closures,snapshot);
    // From a roadblock it sets off slowly: it keeps its lane until nobody comes up fast from behind, then crosses over.
    const v=actor.vehicle.speedMps,crossing=actor.status==='withdrawing'&&v<CROSS_OVER.slowMps&&Math.abs(actor.laneOffsetM-centre)>.3&&
      this.coordinator.obstacles.some(o=>o.id!==actor.id&&o.direction===actor.direction&&o.speedMps>v+CROSS_OVER.fasterMps&&o.progressM<actor.progressM&&actor.progressM-o.progressM<(o.speedMps-v)*CROSS_OVER.gapS);
    if(crossing){keepLaneLimits(actor,this.laneLimits(undefined,actor.progressM,def.widthM,true));return;}
    actor.laneOffsetM=easeLateral(actor.laneOffsetM,centre,actor.vehicle.speedMps,VEHICLE_FIXED_DT);
    if(Math.abs(actor.laneOffsetM-centre)<.3||closures?.sharedLaneM(actor.progressM,actor.laneOffsetM)!==undefined)delete actor.laneLimitsM;else keepLaneLimits(actor,this.laneLimits(undefined,actor.progressM,def.widthM,true));
  }
  /** A unit after a speeding racer goes back to its patrol when the player becomes the call, the racer is gone or time is up. */
  private otherDriver(campaign:CampaignState,state:WorldActorsState,id:string){
    const racer=campaign.rivals.find(r=>r.id===id);
    if(racer)return racer;
    const car=state.ground.find(a=>a.id===id&&a.kind==='civilian'&&a.status==='cruising');
    if(car)return {id,progressM:car.progressM,speedMps:car.vehicle.speedMps,status:'cruising'};
  }
  private readonly stops = new WeakMap<WorldGroundActor,{id:string;checkS:number;offset?:number;heldS:number}>();
  private stoppedDriver(actor:WorldGroundActor,id:string,now:number,closures?:LaneClosures){
    const cars=this.coordinator.obstacles, car=cars.find(c=>c.id===id);
    if(!car||!this.coordinator.states.has(id))return false;
    let stop=this.stops.get(actor);
    if(!stop||stop.id!==id)this.stops.set(actor,stop={id,checkS:0,heldS:0});
    if(now>=stop.checkS){
      stop.offset=closures?.covers(car.progressM,200)?undefined:speedCheckOffset(this.route,car.progressM,car.widthM);
      stop.checkS=now+.25;
    }
    const plan=stop.offset===undefined?undefined:pullOver(car,stop.offset,crossSection(this.route.sample(car.progressM).width).rightEdgeM,cars);
    if(plan)this.coordinator.pullOvers.set(id,plan);
    stop.heldS=plan?.speedMps===0&&Math.abs(car.speedMps)<.4?stop.heldS+VEHICLE_FIXED_DT:0;
    return stop.heldS>=3;
  }
  private stepRivalChase(campaign:CampaignState,state:WorldActorsState,actor:WorldGroundActor,called:boolean,separationM:number,closures?:LaneClosures):void{
    const rival=this.otherDriver(campaign,state,actor.quarryId!);actor.quarryS=(actor.quarryS??0)+VEHICLE_FIXED_DT;
    const gap=rival?rival.progressM-actor.progressM:Infinity;
    if(rival&&['cruising','racing','servicing'].includes(rival.status)&&actor.quarryS<RIVAL_CHASE_S&&gap<600&&gap>-120&&!(called&&separationM<900&&(campaign.pursuit.activeUnits??0)<2)&&campaign.pursuit.stage!=='caught'){
      if(gap<0||gap>85||actor.boardingS||!this.stoppedDriver(actor,rival.id,state.elapsedS,closures))return;
    }
    const stopped=(this.stops.get(actor)?.heldS??0)>=3;
    this.stops.delete(actor);
    record(state,actor,'withdrawing',stopped?'The speeding driver stopped on the shoulder.':called?'The unit left a racer to answer the call about the player.':'The unit lost a racer and went back on patrol.');
    delete actor.quarryId;delete actor.quarryS;actor.noticeS=-60;actor.status='patrolling';
  }
  /** An ordinary driver hearing a siren behind eases off and moves over, then moves back once the units are past. */
  private giveWay(actor:WorldGroundActor,base:number,aheadM:number,widthM:number,sirens:readonly WorldGroundActor[]):void{
    const coming=sirens.some(unit=>{const notice=yieldNoticeM(actor.id,unit.vehicle.speedMps);const back=(actor.progressM-unit.progressM)*actor.direction;return unit.direction===actor.direction?back>-14&&back<notice:back<0&&back>-notice;});
    if(!coming&&!actor.yieldM){delete actor.yieldM;delete actor.laneLimitsM;actor.targetSpeedMps=actor.initialTargetSpeedMps;return;}
    const width=this.route.sample(aheadM).width,twoWay=this.route.twoWayAt(actor.progressM),centres=twoWay?twoWayLaneCentres(width, eastHasExtra(this.route, aheadM)).ours:carriagewayLayout(width).laneCentresM;
    // Works in the driver's own frame: positive is towards their right-hand edge.
    const side=actor.direction,edge=(twoWay?undividedSection(width):crossSection(width)).pavedRightM;
    const clearTo=(offset:number)=>!this.coordinator.obstacles.some(other=>other.id!==actor.id&&Math.abs(other.laneOffsetM-offset)<(other.widthM+widthM)/2+.4&&other.progressM-actor.progressM<16&&other.progressM-actor.progressM>-14-Math.max(0,other.speedMps-actor.vehicle.speedMps)*2.5);
    const current=(actor.yieldM??0),wish=coming?side*yieldOffsetM({baseM:side*base,slowLaneM:side>0?centres[0]!:side*base,pavedRightM:edge,widthM,slowLaneClear:side>0&&clearTo(centres[0]!)}):Math.abs(current)<2||clearTo(base)?0:current;
    // Never in behind something that stands there, a patrol car at a crash, one that is stopping there or a parked car: from there it could not get out again.
    const speed=Math.max(0,actor.vehicle.speedMps),length=getVehicleDefinition(actor.vehicle.definitionId).lengthM;let standsM=Infinity;
    if(Math.abs(wish)>.2||Math.abs(current)>.2)for(const other of this.coordinator.obstacles){
      const ahead=(other.progressM-actor.progressM)*side,apart=(other.widthM+widthM)/2;
      if(other.id===actor.id||other.direction!==side||ahead<=0||ahead>30+speed*3||other.speedMps>=2&&other.speedMps>=speed-1)continue;
      if(Math.abs(other.laneOffsetM-actor.laneOffsetM)<apart+.3&&Math.abs(other.laneOffsetM-base)>apart+.2||coming&&Math.abs(other.laneOffsetM-base-wish)<apart+.3&&Math.abs(other.laneOffsetM-base)>apart+.2)standsM=Math.min(standsM,ahead-(other.lengthM+length)/2);
    }
    const blocked=standsM<Infinity,goal=blocked?0:wish;
    // A racer about to come past has chosen its way round this car already: stay put until it is by.
    const passing=this.coordinator.obstacles.some(other=>{const back=(actor.progressM-other.progressM)*side,closing=other.speedMps-actor.vehicle.speedMps;return other.direction===side&&!other.id.startsWith('police-')&&closing>8&&back>-8&&back<closing*PASSING_S&&(!blocked||Math.abs(other.laneOffsetM-base)<(other.widthM+widthM)/2+.3);});
    actor.yieldM=easeLateral(current,passing?current:goal,blocked?Math.max(2,Math.min(8,speed)):Math.min(8,actor.vehicle.speedMps),VEHICLE_FIXED_DT);if(!coming&&Math.abs(actor.yieldM)<.02)delete actor.yieldM;
    actor.laneOffsetM=base+(actor.yieldM??0);
    if(side>0)keepLaneLimits(actor,this.laneLimits(undefined,actor.progressM,widthM,true));else keepLaneLimits(actor,[-edge+widthM/2+.3,side*centres[0]!+1]);
    // A driver still in the way in the passing lane keeps moving until the slow lane is free.
    actor.targetSpeedMps=actor.initialTargetSpeedMps*(coming?Math.abs(goal)>.2?.72:1:1);
    // Still beside its lane with that thing ahead: it stops far enough back to turn out again.
    if(blocked&&Math.abs(actor.yieldM??0)>.3)actor.targetSpeedMps=Math.min(actor.targetSpeedMps,Math.max(passing?0:2,Math.sqrt(5*Math.max(0,standsM-7-length*.6))));
  }
  /**
   * Lane a civilian on this carriageway drives in next: the next lane left to pass a slower vehicle ahead (one more than
   * 2.5 m/s below what this driver wants, within a few seconds), when that lane is clear behind and ahead and moving
   * faster; back to the right once that lane is clear and nothing there would slow it down. Decided at most once a
   * second, and not again for several seconds after a change.
   */
  private laneChoice(actor:WorldGroundActor,lane:TrafficLane,metadata:RouteMetadata,snapshot:readonly RouteFollowerObstacle[],elapsedS:number):TrafficLane{
    if((this.nextLaneDecisionS.get(actor.id)??0)>elapsedS)return lane;
    this.nextLaneDecisionS.set(actor.id,elapsedS+1);
    // A proposal expires at the next look. Recheck both gaps before committing.
    const proposed=this.proposedLane.get(actor.id);
    this.proposedLane.delete(actor.id);
    if(proposed!==undefined)this.signalling.delete(actor.id);
    // Coming up to a closed lane nobody changes lanes to pass, or back into the lane that ends.
    if(metadata.laneClosures?.covers(actor.progressM,1000))return this.laneAtOffset(actor,lane,metadata);
    const peers=this.lanes(metadata).filter(item=>item.direction===lane.direction&&item.carriageway===lane.carriageway).sort((a,b)=>a.id-b.id);
    const index=peers.findIndex(item=>item.id===lane.id),left=peers[index+1],right=peers[index-1];
    if(!left&&!right)return lane;
    const speed=Math.max(0,actor.vehicle.speedMps),wanted=actor.initialTargetSpeedMps,direction=actor.direction;
    const {lengthM:ownLength,widthM:ownWidth}=getVehicleDefinition(actor.vehicle.definitionId);
    const others=snapshot.filter(other=>other.id!==actor.id&&other.direction===direction);
    const offsetOf=(item:TrafficLane)=>this.laneOffset(item,metadata,actor.progressM);
    // What stands half in the lane counts where the car would not fit past it.
    const inLane=(other:RouteFollowerObstacle,offset:number)=>Math.abs(other.laneOffsetM-offset)<(other.standOffM!==undefined?other.widthM/2+1.2:other.speedMps<1?(other.widthM+ownWidth)/2+.25:1.9);
    const lead=(offset:number)=>others.reduce<{gapM:number;speedMps:number}|null>((best,other)=>{
      const gap=(other.progressM-actor.progressM)*direction;
      return inLane(other,offset)&&gap>0&&gap<150&&(!best||gap<best.gapM)?{gapM:gap,speedMps:other.speedMps}:best;
    },null);
    const own=lead(offsetOf(lane));
    // Stuck behind something that stands: after a while a driver takes a smaller gap, and whoever comes in that lane lets it in.
    if(speed>1.5||!own||own.gapM>30||own.speedMps>1)this.stuckSince.delete(actor);else if(!this.stuckSince.has(actor))this.stuckSince.set(actor,elapsedS);
    const pushy=elapsedS-(this.stuckSince.get(actor)??elapsedS)>3+6*(actor.profile?.patience??.5);
    const clear=(offset:number)=>others.every(other=>{
      if(!inLane(other,offset))return true;
      const gap=(other.progressM-actor.progressM)*direction;
      const extra=Math.max(0,(ownLength+other.lengthM)/2-5);
      if(pushy)return gap>=0?gap>extra+7:-gap>extra+7+Math.max(0,other.speedMps-speed)*2;
      return gap>=0?gap>extra+20+speed*.9+Math.max(0,speed-other.speedMps)*2.5:-gap>extra+10+other.speedMps*.8+Math.max(0,other.speedMps-speed)*3;
    });
    const change=(next:TrafficLane,side:'left'|'right',holdS:number)=>{
      this.signalling.set(actor.id,{side,untilS:elapsedS+3.5});
      if(proposed!==next.id){this.proposedLane.set(actor.id,next.id);return lane;}
      this.nextLaneDecisionS.set(actor.id,elapsedS+holdS);
      return next;
    };
    if(pushy)for(const [next,side] of [[index+1<peers.length?left:undefined,'left'],[right,'right']] as const){
      const there=next&&lead(offsetOf(next));
      if(next&&clear(offsetOf(next))&&(!there||there.gapM>own!.gapM+8||there.speedMps>2))return change(next,side,5);
    }
    if(index+1<peers.length&&ownLength<=12&&left&&own&&own.gapM<25+speed*2.5&&own.speedMps<wanted-1-3*(actor.profile?.patience??.5)&&clear(offsetOf(left))){
      const there=lead(offsetOf(left));
      if(!there||there.speedMps>own.speedMps+2)return change(left,'left',3+6*(actor.profile?.patience??.5));
    }
    if(right&&clear(offsetOf(right))){
      const there=lead(offsetOf(right));
      if(!there||there.gapM>155-70*(actor.profile?.keepRight??.5)||there.speedMps>=wanted-1)return change(right,'right',8);
    }
    return lane;
  }
  private readonly wedged=new WeakMap<WorldGroundActor,{sinceS:number;backS?:number}>();
  /** A driver on the way round something that stands there, who came up too close to get past, goes back a few metres where there is room and tries again. */
  private backOut(actor:WorldGroundActor,elapsedS:number):void{
    if(!this.coordinator.states.has(actor.id)){delete actor.backToM;return;}
    const {lengthM,widthM}=getVehicleDefinition(actor.vehicle.definitionId),side=standsAt(actor,this.route);let behindM=99,ahead=false;
    if(Math.abs(actor.vehicle.speedMps)<2.5&&(actor.backToM!==undefined||Math.abs(side-actor.laneOffsetM)>.7))for(const o of this.coordinator.obstacles){
      if(o.id===actor.id||Math.abs(o.laneOffsetM-side)>(o.widthM+widthM)/2+.3)continue;
      const gap=Math.abs(o.progressM-actor.progressM)-(o.lengthM+lengthM)/2;
      if(o.progressM<actor.progressM)behindM=Math.min(behindM,gap);else if(gap<1.8&&Math.abs(o.speedMps)<.5)ahead=true;
    }
    const was=this.wedged.get(actor);
    if(actor.backToM!==undefined){
      if(!was||behindM<.8||actor.progressM<actor.backToM+.4||elapsedS-(was.backS??0)>9){delete actor.backToM;this.wedged.delete(actor);}
      return;
    }
    if(!ahead||Math.abs(actor.vehicle.speedMps)>.3){this.wedged.delete(actor);return;}
    if(!was)this.wedged.set(actor,{sinceS:elapsedS});
    else if(elapsedS-was.sinceS>2.5&&behindM>2.4){was.backS=elapsedS;actor.backToM=actor.progressM-Math.min(5,behindM-1);}
  }
  /** The lane of this carriageway nearest to where the driver is now: after a closure it carries on in the lane that was open. */
  private laneAtOffset(actor:WorldGroundActor,lane:TrafficLane,metadata:RouteMetadata):TrafficLane{
    const drift=this.laneDrift.get(actor.id)??actor.laneOffsetM;let best=lane,off=Math.abs(this.laneOffset(lane,metadata,actor.progressM)-drift)-.5;
    if(!metadata.laneClosures?.covers(actor.progressM,0))return lane;
    for(const item of this.lanes(metadata))if(item.direction===lane.direction&&item.carriageway===lane.carriageway){const d=Math.abs(this.laneOffset(item,metadata,actor.progressM)-drift);if(d<off){best=item;off=d;}}
    return best;
  }
  /**
   * Where an ordinary driver steers past roadworks or a crash: its own lane, or the open one once there is a gap in it.
   * Without a gap it stays in its lane and comes to a stop before the cones (their obstacles), then moves out from there.
   */
  private readonly merging=new Set<string>();
  private pastClosure(actor:WorldGroundActor,laneM:number,closures:LaneClosures|undefined,snapshot:readonly RouteFollowerObstacle[]):number{
    if(!closures||actor.direction<0)return laneM;
    const shared=closures.sharedLaneM(actor.progressM,actor.laneOffsetM);if(shared!==undefined)return shared;
    if(closures.sharedLaneM(actor.progressM)!==undefined)return laneM; // The other direction still has its turn: it waits in its own lane.
    const open=closures.openLaneM(actor.progressM,laneM);if(open===laneM){this.merging.delete(actor.id);return laneM;}
    if(this.merging.has(actor.id))return open;
    const def=getVehicleDefinition(actor.vehicle.definitionId),speed=Math.max(0,actor.vehicle.speedMps);
    const clear=snapshot.every(other=>{
      if(other.id===actor.id||other.standOffM!==undefined||Math.abs(other.laneOffsetM-open)>(other.widthM+def.widthM)/2+.4)return true;
      const gap=other.progressM-actor.progressM,lengths=(other.lengthM+def.lengthM)/2;
      return gap>0?gap>lengths+4+speed*.5+Math.max(0,speed-other.speedMps)*2:-gap>lengths+4+other.speedMps*.4+Math.max(0,other.speedMps-speed)*2.2;
    });
    if(!clear)return laneM;
    this.merging.add(actor.id);this.signalling.set(actor.id,{side:open<laneM?'left':'right',untilS:(this.campaign?.elapsedS??0)+3.5});return open;
  }
  private nextTurnsS=-1;
  /** Ten times a second: who is at the lanes that serve both directions, and whose turn it is there. */
  private takeTurns(campaign:CampaignState,closures:LaneClosures,snapshot:readonly RouteFollowerObstacle[],progressM:number,elapsedS:number):void{
    if(elapsedS<this.nextTurnsS&&this.nextTurnsS-elapsedS<.2)return;this.nextTurnsS=elapsedS+.1-1e-9;
    const racers=new Set(['player',...campaign.rivals.filter(rival=>rival.status==='racing').map(rival=>rival.id)]),users:ClosureRoadUser[]=[];
    for(const o of snapshot){
      const actor=this.registered.get(o.id);if(o.standOffM!==undefined||!actor&&!racers.has(o.id)||actor?.status==='disabled')continue;
      users.push({progressM:o.progressM,speedMps:o.speedMps,laneOffsetM:o.laneOffsetM,direction:o.direction,racing:!actor||actor.status==='responding'});
    }
    // The oncoming traffic without a body counts too: its cars queue at the same line and wait for the same turns, and a light
    // that cannot see that queue either holds it for good or waves our side into the approach it is already committed to. Ours is
    // left out: where one lane serves both directions our lane is the shut one, so those cars are parked for good and can never
    // take a turn, and counting them would hold the other direction at a red for a side that cannot move. Across the road is not
    // known for a car with no body, and the turns do not ask for it.
    // Only the ones that are queueing count. A car still rolling through has no body to hold the lane with, and counting a
    // stream of them holds our side for good: the turn can only change hands when the lane is empty, and a car with no body
    // is always 'inside' while it rolls, so the light would never come back round. A queue standing at the line is what the
    // turn needs to see, and a stopped car inside the stretch still marks it occupied below.
    for(const agent of campaign.traffic.agents)if(agent.direction<0)users.push({progressM:agent.progressM,speedMps:agent.speedMps,laneOffsetM:0,direction:agent.direction,racing:false,bodiless:true});
    closures.updateTurns(users,progressM,elapsedS);
  }
  private obstacleSnapshot(campaign:CampaignState,context:PhysicalAgentContext,at?:RouteProjection):RouteFollowerObstacle[]{
    // Before physics, the caller already projected the unchanged player pose. After physics it must be projected afresh.
    const obstacles:RouteFollowerObstacle[]=[];const player=this.coordinator.physics.state,projection=at??this.route.project(player.position.x,player.position.z,context.playerProgressM,350),def=getVehicleDefinition(player.definitionId);
    obstacles.push({id:'player',progressM:projection.chainage,laneOffsetM:projection.lateral,direction:Math.cos(angle(player.heading-projection.sample.heading))<0?-1:1,speedMps:Math.max(0,player.speedMps),lengthM:def.lengthM,widthM:def.widthM});
    for(const actor of this.registered.values()){const size=footprint(this.route,actor.vehicle,actor.progressM);
      // Someone who drives counts in the lane it is making for; who stands counts where it stands, which can be half in a lane.
      let lateral=actor.laneOffsetM;
      if(actor.vehicle.speedMps<1&&this.coordinator.states.has(actor.id))lateral=standsAt(actor,this.route);
      obstacles.push({id:actor.id,progressM:actor.progressM,laneOffsetM:lateral,direction:actor.direction,speedMps:Math.max(0,actor.vehicle.speedMps),lengthM:size.lengthM,widthM:size.widthM});}
    for(const rival of campaign.rivals){if(rival.status==='queued')continue;const d=getVehicleDefinition(rival.carId),p=this.route.project(rival.vehicle.position.x,rival.vehicle.position.z,rival.progressM,80);obstacles.push({id:rival.id,progressM:rival.progressM,laneOffsetM:p.lateral,direction:1,speedMps:Math.max(0,rival.speedMps),lengthM:d.lengthM,widthM:d.widthM});}
    obstacles.push(...this.coordinator.laid);
    const shut=context.routeMetadata.laneClosures?.obstacles(context.playerProgressM);if(shut)obstacles.push(...shut);
    return obstacles;
  }
  afterPhysics(campaign:CampaignState,context:PhysicalAgentContext,dt:number):void {
    if(this.preparedAt===null||Math.abs(dt-VEHICLE_FIXED_DT)>1e-10||Math.abs(this.coordinator.physics.state.elapsedS-this.preparedAt-dt)>1e-7)throw new Error('World actors require exactly one shared fixed physics tick');
    const state=this.attach(campaign);state.elapsedS=campaign.elapsedS+dt;
    const floor = this.coordinator.physics.lowestStaticCollisionY;
    if (floor !== null) for (const actor of state.ground) {
      // Below every installed collider, this body cannot land on the world.
      const live = this.coordinator.states.get(actor.id);
      if (!live || !(live.position.y < floor - LOST_ACTOR_CLEARANCE_M)) continue;
      this.retire(state, actor, 'Vehicle fell below all installed collision and could not continue.');
      if (actor.kind === 'civilian') retireTrafficAgent(campaign.traffic, actor.id);
    }
    const obstacles=this.obstacleSnapshot(campaign,context);this.playerPlace={progressM:obstacles[0]!.progressM,lateralM:obstacles[0]!.laneOffsetM};
    if(state.strip){
      const trap=state.strip;
      crossStrip(trap,this.coordinator.physics.state,dt);
      for(const actor of state.ground)crossStrip(trap,actor.vehicle,dt);
      for(const rival of campaign.rivals)if(rival.status==='racing')crossStrip(trap,rival.vehicle,dt);
      // Its officers pull it in once the player has gone by, or when it is no longer needed; it is gone only where nobody sees it go.
      if(this.playerPlace.progressM>trap.station+STRIP.passedM||state.elapsedS>trap.expires)dragStrip(trap,dt);
      if((trap.pulledM??0)>=STRIP.dragM&&distance(trap,this.coordinator.physics.state.position)>STRIP.unseenM)delete state.strip;
    }
    const last=this.coordinator.physics.lastImpact,struck=last?.elapsedS===this.coordinator.physics.state.elapsedS?last:undefined;
    for(const actor of this.registered.values()) {
      if(actor.vehicle.carriedBy)continue;
      const previous=this.previousProgress.get(actor.id)??actor.progressM;
      const unseen=!this.coordinator.states.has(actor.id);
      if(!unseen)this.coasters.delete(actor.id);
      else if(actor.incident&&(actor.incident.anchor||actor.incident.clear||actor.incident.recovery?.work)){
        // Far traffic must not overwrite the recovery displacement with its
        // cached lane offset or restart a parked wreck during the next tick.
        this.coasters.delete(actor.id);
      }
      else if(actor.kind==='civilian'&&actor.status!=='disabled'&&!actor.vehicle.destroyed)this.coastUnseen(actor,obstacles,context,dt);
      else {
        const vehicle=actor.vehicle,oldHeading=vehicle.heading,oldRoad=trafficRoad(this.route,actor.progressM,actor.direction),oldHeight=vehicle.position.y;
        const oldRotation=vehicle.rotation?{...vehicle.rotation}:roadRotation(vehicle.heading,oldRoad.grade*actor.direction);
        const unpromotedNear=distance(vehicle.position,this.coordinator.physics.state.position)<this.coordinator.options.promotionRadiusM&&!(actor.kind==='civilian'&&drawingApart(actor.progressM-context.playerProgressM,vehicle.speedMps*actor.direction-this.coordinator.physics.state.speedMps));
        const control=routeFollowingControl(vehicle,this.route,{progressM:actor.progressM,laneOffsetM:actor.laneOffsetM,direction:actor.direction,targetSpeedMps:actor.status==='disabled'||(unpromotedNear&&!(actor.kind==='police'&&actor.status==='responding'))?0:actor.targetSpeedMps,endM:Math.min(this.route.length,context.routeMetadata.availableLengthM),through:actor.kind==='civilian',headwayS:actor.headwayS,stopM:actor.stopM,maxAccelerationMps2:actor.maxAccelerationMps2,maxThrottle:actor.maxThrottle,laneLimitsM:actor.laneLimitsM,cornerGripFraction:actor.cornerGripFraction,cornerLimitG:actor.cornerLimitG,brakeGripFraction:actor.brakeGripFraction,previewMaxM:actor.previewMaxM,grip:context.environment?.grip,obstacles,selfId:actor.id});
        advanceVehicle(vehicle,{...control.input,nitro:false},{...context.environment,gradeRad:Math.atan(oldRoad.grade*actor.direction)},dt);
        const projected=trafficProjection(this.route,vehicle,actor.progressM,Math.max(60,Math.abs(vehicle.speedMps)),actor.direction).chainage;
        const plausible=plausibleProgressStep(this.route,previous,Math.abs(actor.laneOffsetM)+1,vehicle.speedMps,dt);
        actor.progressM=Math.abs(projected-previous)<=plausible?projected:previous;
        const newRoad=trafficRoad(this.route,actor.progressM,actor.direction),gradeChange=Math.atan(newRoad.grade*actor.direction)-Math.atan(oldRoad.grade*actor.direction);
        // Far motion is constrained to the continuous source road profile. Move
        // by the actual road-height delta, retaining the exact migrated clearance
        // offset; do not snap to a stock chassis height or alter an unseen X/Z pose.
        // Level ground beside the road rises or falls with the road's direction, as the frame leans.
        if(actor.progressM===projected&&actor.direction<0){
          const beside=(s:number,road:typeof oldRoad)=>road.y+levelBeside(this.route,s,actor.laneOffsetM,road.heading,road.width,-1);
          vehicle.position.y=oldHeight+beside(projected,newRoad)-beside(previous,oldRoad);
        }else if(actor.progressM===projected)vehicle.position.y=oldHeight+newRoad.y-oldRoad.y+actor.laneOffsetM*(levelAcross(this.route,actor.progressM,newRoad.heading)-levelAcross(this.route,actor.progressM,oldRoad.heading));
        vehicle.rotation=gradeRotation(turnRotation(oldRotation,angle(vehicle.heading-oldHeading)),vehicle.heading,gradeChange);
        const q=vehicle.rotation,up={x:2*(q.x*q.y-q.w*q.z),y:1-2*(q.x*q.x+q.z*q.z),z:2*(q.y*q.z+q.w*q.x)},angular=vehicle.angularVelocity??{x:0,y:0,z:0},oldYaw=angular.x*up.x+angular.y*up.y+angular.z*up.z;
        vehicle.angularVelocity={x:angular.x+up.x*(vehicle.yawRate-oldYaw),y:angular.y+up.y*(vehicle.yawRate-oldYaw),z:angular.z+up.z*(vehicle.yawRate-oldYaw)};
      }
      const plausible=plausibleProgressStep(this.route,previous,Math.abs(actor.laneOffsetM)+1,actor.vehicle.speedMps,dt);
      // A step too long is a wrong reading, once or twice. Held for ever, it would leave the car's place in traffic behind while the car drives on;
      // a car led along the road (far-traffic.ts) knows its place, which can shift by a little when that begins.
      if(Math.abs(actor.progressM-previous)>plausible&&!this.coordinator.coasts(actor.id)){
        const held=(this.heldPlace.get(actor)??0)+1;
        if(held<=HELD_STEPS){this.heldPlace.set(actor,held);actor.progressM=previous;}else this.heldPlace.delete(actor);
      }else this.heldPlace.delete(actor);
      actor.lightPhaseS=(actor.lightPhaseS+dt)%1;
      // A heavy vehicle that a car ran into hardly bends, but its driver has felt it.
      const felt=struck?.otherActorId===actor.id&&struck.deltaVMps>FELT_MPS,bent=actor.vehicle.damage.structure>actor.damageRecorded+.015;
      if((bent||felt&&!actor.incident)&&state.elapsedS-actor.lastImpactS>.5){
        record(state,actor,'impact','Shared vehicle contact changed the persistent damage state.');
        // Whoever was hit stops and waits for the police, the ambulance and the tow truck (incident.ts).
        if(actor.kind==='civilian'&&!actor.crew)actor.incident??={time:state.elapsedS,station:actor.progressM,sent:0,next:state.elapsedS};
        actor.lastImpactS=state.elapsedS;actor.damageRecorded=actor.vehicle.damage.structure;
      }
      if(actor.kind==='civilian')this.syncTraffic(campaign,actor,dt);
    }
    this.refreshScene(state);
    this.updatePresence(campaign,context,dt);
    if(hasPolice(campaign)){
      const p=obstacles[0]!,road=this.route.sample(p.progressM);
      // On the other direction's side of the road the player is at fault for meeting what comes there, however slowly they went.
      const hit=this.coordinator.physics.lastImpact;
      if(hit?.otherActorId&&hit.elapsedS===this.coordinator.physics.state.elapsedS&&this.beforeMps>1&&this.route.twoWayAt(p.progressM)&&p.laneOffsetM<0&&
         Math.cos(this.coordinator.physics.state.heading-road.heading)>0&&state.ground.some(actor=>actor.id===hit.otherActorId&&actor.direction<0))hit.atFault=true;
      this.drivingEvent=this.events.sample(state.elapsedS,obstacles,!!context.routeMetadata.laneClosures?.occupies(p.progressM,p.laneOffsetM),
        !context.autopilot&&(Math.abs(p.laneOffsetM)>road.width/2||this.route.twoWayAt(p.progressM)&&p.laneOffsetM<0));
      if(this.drivingEvent||this.coordinator.physics.lastImpact?.elapsedS===this.coordinator.physics.state.elapsedS&&this.coordinator.physics.lastImpact.atFault&&this.coordinator.physics.lastImpact.otherActorId)for(const actor of this.visible.values()){
        if(actor.kind!=='police'||!this.sight.get(actor.id))continue;
        if(actor.status==='patrolling')actor.noticed='incident';
        if(actor.chase){
          const ceiling=actor.chase.beganS+DRIVING[campaign.pursuit.difficulty].seconds*1.1;
          actor.chase.untilS=Math.max(actor.chase.untilS,Math.min(ceiling,actor.chase.untilS+5));
        }
      }
    }
    this.updateAircraft(campaign,state,context,dt);
    this.preparedAt=null;
  }
  /** Ordinary traffic out of sight moves along its lane, as it does in sight with nobody near (far-traffic.ts). */
  private coastUnseen(actor:WorldGroundActor,obstacles:readonly RouteFollowerObstacle[],context:PhysicalAgentContext,dt:number):void{
    const vehicle=actor.vehicle;let coaster=this.coasters.get(actor.id);
    if(!coaster){const at=trafficProjection(this.route,vehicle,actor.progressM,60,actor.direction);this.coasters.set(actor.id,coaster=new Coaster(vehicle,this.route,at.chainage,actor.direction,context.elapsedS+(actor.id.charCodeAt(actor.id.length-1)%6)/30,roadRotation));}
    coaster.look(vehicle,context.elapsedS,Math.min(actor.maxAccelerationMps2??1.5,2.5),()=>{
      const near=distance(vehicle.position,this.coordinator.physics.state.position)<this.coordinator.options.promotionRadiusM&&!drawingApart(actor.progressM-context.playerProgressM,vehicle.speedMps*actor.direction-this.coordinator.physics.state.speedMps);
      // Past roadworks it looks along the open lane it is on its way to, or it would never leave the cones that stopped it.
      return near?0:routeFollowingControl(vehicle,this.route,{progressM:actor.progressM,laneOffsetM:context.routeMetadata.laneClosures?.covers(actor.progressM)?actor.laneOffsetM:coaster.offsetM,stopM:actor.stopM,direction:actor.direction,targetSpeedMps:actor.targetSpeedMps,endM:Math.min(this.route.length,context.routeMetadata.availableLengthM),through:actor.kind==='civilian',headwayS:actor.headwayS,maxAccelerationMps2:actor.maxAccelerationMps2,laneLimitsM:actor.laneLimitsM,cornerGripFraction:actor.cornerGripFraction,cornerLimitG:actor.cornerLimitG,brakeGripFraction:actor.brakeGripFraction,previewMaxM:actor.previewMaxM,grip:context.environment?.grip,obstacles,selfId:actor.id}).targetSpeedMps;
    });
    actor.progressM=coaster.move(vehicle,actor.laneOffsetM,dt,crossesOver(this.route,actor.progressM,actor.direction,Math.abs(coaster.offsetM-actor.laneOffsetM)));
  }
  private refreshScene(state:WorldActorsState):void {
    this.visible.clear();for(const actor of state.ground)if(this.coordinator.states.has(actor.id))this.visible.set(actor.id,actor);
    this.scene.helicopter=state.helicopter;
  }
  private hasLineOfSight(from:Vec3,to:Vec3,excludeId?:string,targetId?:string):boolean{
    const physics=this.coordinator.physics,delta={x:to.x-from.x,y:to.y-from.y,z:to.z-from.z},length=Math.hypot(delta.x,delta.y,delta.z);if(length<.001)return true;
    const origin={x:from.x-physics.origin.x,y:from.y-physics.origin.y,z:from.z-physics.origin.z};
    const ray=new Ray(origin,{x:delta.x/length,y:delta.y/length,z:delta.z/length});
    const hit=physics.world.castRay(ray,length,true,undefined,undefined,undefined,excludeId?this.coordinator.getPhysicalActor(excludeId)?.body:undefined);
    return !hit||hit.collider.parent()?.handle===(targetId===undefined?physics.body:this.coordinator.getPhysicalActor(targetId)?.body)?.handle;
  }
  private updatePresence(campaign:CampaignState,context:PhysicalAgentContext,dt:number):void{
    this.speedNotice=null;this.nearbyPursuers=0;this.airGuidance=false;this.observedRaceIncident=false;this.failingToStop=false;this.seenByPolice=false;const player=this.coordinator.physics.state,state=campaign.worldActors!;
    if(!hasPolice(campaign)){this.witness='none';return;}
    const aircraft=state.helicopter;this.airGuidance=!!aircraft&&aircraft.phase==='tracking'&&aircraft.lineOfSight;if(this.airGuidance)this.seenByPolice=true;
    const playerDef=getVehicleDefinition(player.definitionId),target={...player.position,y:player.position.y+.3},speed=Math.abs(player.speedMps),limit=context.routeMetadata.roadSpeedMps??27.8;
    // Looking around costs a ray per unit, so it happens ten times a second and at once for a unit within 40 m.
    const look=state.elapsedS<this.lastLookAt||state.elapsedS-this.lastLookAt>=.1-1e-9;if(look)this.lastLookAt=state.elapsedS;
    const fog=campaign.weather.fog,eyes=(actor:WorldGroundActor)=>({...actor.vehicle.position,y:actor.vehicle.position.y+.35});let police=false;
    for(const id of this.sight.keys())if(!this.visible.has(id))this.sight.delete(id);
    for(const actor of this.visible.values()){
      if(actor.kind!=='police'||actor.status==='disabled')continue;
      const responding=actor.status==='responding'&&actor.quarryId===undefined,separation=distance(actor.vehicle.position,player.position);
      const inRange=separation<=sightRangeM(responding,fog)&&Math.abs(actor.vehicle.position.y-player.position.y)<=5+separation*.08;
      if(!inRange)this.sight.set(actor.id,false);else if(look||separation<40||!this.sight.has(actor.id))this.sight.set(actor.id,this.hasLineOfSight(eyes(actor),target,actor.id));
      if(look&&!actor.parked&&!actor.noticed&&actor.status==='patrolling')this.watchRivals(campaign,state,actor,limit,fog);
      if(actor.status==='withdrawing')continue;
      const posted=context.routeMetadata.roadSpeedAt?.(actor.progressM)??limit;
      const threshold=posted+speedMarginKmh[campaign.pursuit.difficulty]/3.6;
      if(actor.parked&&actor.status==='patrolling'){
        const measured=measuredSpeed(this.beforeM-(this.previousProgress.get(actor.id)??actor.progressM),
          this.playerPlace.progressM-actor.progressM,this.beforeMps,speed,threshold);
        if(campaign.pursuit.stage==='caught')continue;
        // A passing car can mask the player for the crossing tick. Keep a recent
        // clear approach, but never infer a pass through terrain from distance alone.
        if(measured===undefined||(!this.sight.get(actor.id)&&state.elapsedS-(this.lastApproach.get(actor)??-Infinity)>.15)){
          if(this.sight.get(actor.id)&&this.playerPlace.progressM<actor.progressM)this.lastApproach.set(actor,state.elapsedS);
          for(const [id,old] of this.beforeChecks){
            if(old.m>=actor.progressM||actor.progressM-old.m>3)continue;
            const driver=this.otherDriver(campaign,state,id),body=this.coordinator.states.get(id);
            if(!driver||!body||measuredSpeed(old.m-actor.progressM,driver.progressM-actor.progressM,old.speed,driver.speedMps,threshold)===undefined)continue;
            if(distance(body.position,actor.vehicle.position)>sightRangeM(false,fog)||!this.hasLineOfSight(eyes(actor),body.position,actor.id,id))continue;
            actor.quarryId=id;actor.quarryS=0;actor.status='responding';actor.emergencyLights=true;delete actor.parked;actor.pullingOut=true;
            record(state,actor,'dispatch','A speeding driver passed the roadside check.');break;
          }
          continue;
        }
        actor.chase=beginChase(actor.id,campaign.pursuit.difficulty,state.elapsedS,'speeding');
        actor.status='responding';actor.emergencyLights=true;
        delete actor.parked;actor.pullingOut=true;delete actor.noticed;delete actor.reactS;
        state.contact={progressM:this.playerPlace.progressM,lateralM:this.playerPlace.lateralM,speedMps:speed,ageS:0};
        const pursuit=campaign.pursuit;
        pursuit.activeUnits=(pursuit.activeUnits??0)+1;
        pursuit.requestedGroundUnits=Math.max(1,pursuit.requestedGroundUnits);
        pursuit.heat=Math.max(25,pursuit.heat);
        this.seenByPolice=true;
        this.speedNotice=`Speeding · ${Math.round(measured*3.6)} km/h · Limit ${Math.round(posted*3.6)} km/h`;
        record(state,actor,'dispatch',this.speedNotice);
      }
      if(!this.sight.get(actor.id))continue;
      police=true;
      if(responding)this.seenByPolice=true;
      if(actor.status==='patrolling'&&speed>threshold&&!actor.noticed){
        actor.noticed='speeding';actor.reactS=reaction(actor.id,campaign.pursuit.difficulty,true);
        state.contact={progressM:this.playerPlace.progressM,lateralM:this.playerPlace.lateralM,speedMps:speed,ageS:0};
      }
      if(speed>limit*(PURSUIT_PRESETS[campaign.pursuit.difficulty].speedingFactor+.05))this.observedRaceIncident=true;
      // Driving on with a responding unit's lights close behind or beside is failing to stop: the
      // response keeps building instead of cooling off while the unit is on the player's bumper.
      if(responding&&separation<150&&speed>10)this.failingToStop=true;
      // A unit counts when it has actually reached the player and is itself nearly stopped; the
      // campaign decides from the player's own speed whether that is a sustained stop. The reach
      // allows for a player stopped off the edge of the road with the unit on the shoulder.
      const def=getVehicleDefinition(actor.vehicle.definitionId),captureDistance=(def.lengthM+playerDef.lengthM)*.5+13;
      if(responding&&separation<captureDistance&&Math.abs(actor.vehicle.speedMps)<4&&speed<6&&Math.abs(actor.vehicle.position.y-player.position.y)<2.5)this.nearbyPursuers++;
    }
    if(look){
      // An ordinary driver close by with a clear view can report what the player does: the two nearest are asked.
      const drivers=[...this.visible.values()].filter(actor=>actor.kind==='civilian'&&actor.status!=='disabled').map(actor=>({actor,m:distance(actor.vehicle.position,player.position)})).filter(item=>item.m<180*(1-.65*fog)).sort((a,b)=>a.m-b.m||(a.actor.id<b.actor.id?-1:1)).slice(0,2);
      this.publicWitness=drivers.some(({actor})=>this.hasLineOfSight({...eyes(actor),y:actor.vehicle.position.y+.6},target,actor.id));
    }
    this.witness=police||this.seenByPolice?'police':this.publicWitness?'public':'none';
    if(state.contact){
      if(this.witness!=='none')state.contact={progressM:this.playerPlace.progressM,lateralM:this.playerPlace.lateralM,speedMps:Math.max(0,player.speedMps),ageS:0};
      else state.contact.ageS=Math.min(1e6,state.contact.ageS+dt);
    }
  }
  /** A patrol that watches another racer go by far over the limit sets off after it, as it would after the player. */
  private watchRivals(campaign:CampaignState,state:WorldActorsState,actor:WorldGroundActor,limitMps:number,fog:number):void{
    if(actor.direction<0)return;
    let seen:string|undefined,nearest=sightRangeM(false,fog);
    if((actor.noticeS??0)>=0&&campaign.pursuit.requestedGroundUnits===0)for(const rival of campaign.rivals){
      const body=this.coordinator.states.get(rival.id);if(!body||rival.status!=='racing'||rival.speedMps<limitMps*1.5)continue;
      const m=distance(body.position,actor.vehicle.position);if(m>=nearest||rival.progressM<actor.progressM-60)continue;
      nearest=m;seen=rival.id;
    }
    if(seen!==undefined&&!this.hasLineOfSight({...actor.vehicle.position,y:actor.vehicle.position.y+.35},this.coordinator.states.get(seen)!.position,actor.id,seen))seen=undefined;
    const notice=actor.noticeS??0;
    if(notice<0){actor.noticeS=Math.min(0,notice+.1);return;}
    if(seen===undefined){delete actor.noticeS;return;}
    actor.noticeS=notice+.1;
    if(actor.noticeS<RIVAL_NOTICE_S+unitHash(actor.id)-1e-9)return;
    delete actor.noticeS;actor.quarryId=seen;actor.quarryS=0;actor.status='responding';actor.emergencyLights=true;
    record(state,actor,'dispatch','The unit saw a speeding racer go by and set off after it.');
  }
  /**
   * Ground height for the aircraft: the terrain grid where there is one (it covers the start of the route only), else the
   * installed collision surfaces, else, past those, a valley rising from the road's own height. Undefined further out: the
   * aircraft slows for land nobody knows.
   */
  private groundBelow(x:number,z:number):number|undefined{
    const key=`${Math.round(x/GROUND_CELL_M)},${Math.round(z/GROUND_CELL_M)}`,known=this.groundCells.get(key);if(known!==undefined)return known;
    const physics=this.coordinator.physics,top=physics.state.position.y+1500;let height=this.options.terrainHeightAt!(x,z);
    if(height===undefined){
      const hit=physics.world.castRay(new Ray({x:x-physics.origin.x,y:top-physics.origin.y,z:z-physics.origin.z},{x:0,y:-1,z:0}),3000,true,QueryFilterFlags.EXCLUDE_DYNAMIC|QueryFilterFlags.EXCLUDE_SENSORS);
      if(hit)height=top-hit.timeOfImpact;
    }
    if(height===undefined){const near=this.route.project(x,z,this.playerPlace.progressM,3000);const off=Math.abs(near.lateral);return off<1500?near.sample.y+15+Math.max(0,off-150)*.3:undefined;}
    if(this.groundCells.size>4000)this.groundCells.clear();this.groundCells.set(key,height);return height;
  }
  private updateAircraft(campaign:CampaignState,state:WorldActorsState,context:PhysicalAgentContext,dt:number):void{
    const sampler=this.options.terrainHeightAt?(x:number,z:number)=>this.groundBelow(x,z):undefined;if(!sampler){if(state.helicopter)throw new Error('Aircraft restoration requires a verified terrain sampler');this.scene.helicopter=null;return;}
    const player=this.coordinator.physics.state,requested=hasPolice(campaign)&&campaign.pursuit.helicopterRequested;
    if(!state.helicopter&&requested&&state.elapsedS>=state.nextAircraftS){
      state.nextAircraftS=state.elapsedS+45;
      const quick=player.speedMps>45;for(const sign of quick?[1,-1]:[-1,1]){const progress=context.playerProgressM+sign*(this.options.spawnRadiusM+150);if(progress<10||progress>context.routeMetadata.availableLengthM-10)continue;const point=this.route.sample(progress),ground=sampler(point.x,point.z);if(ground===undefined||distance(point,player.position)<this.options.visibleRadiusM+150)continue;
        state.serial++;state.helicopter=createHelicopter(`helicopter-${state.serial}`,{x:point.x,y:Math.max(point.y,ground)+70,z:point.z},quick?{heading:point.heading,speedMps:Math.min(player.speedMps*.8,HELICOPTER_LIMITS.speedMps*.8)}:undefined);record(state,null,'aircraft','Fictional aircraft entered continuously from outside the visible area.',state.helicopter.id);break;}
    }
    const aircraft=state.helicopter;if(!aircraft){this.scene.helicopter=null;return;}
    // The crew flies to where the player was last reported once nobody can see them any more.
    const estimate=state.contact?contactEstimate(state.contact):null,lost=estimate&&!estimate.fresh?{at:this.route.sample(clamp(estimate.progressM,0,this.route.length)),speedMps:estimate.speedMps}:null;
    const believed=lost?{position:{x:lost.at.x,y:lost.at.y,z:lost.at.z},velocity:{x:Math.sin(lost.at.heading)*lost.speedMps,y:0,z:Math.cos(lost.at.heading)*lost.speedMps}}
      :{position:player.position,velocity:{x:Math.sin(player.heading)*player.speedMps,y:player.verticalSpeedMps??0,z:Math.cos(player.heading)*player.speedMps}};
    stepHelicopter(aircraft,dt,{playerPosition:player.position,targetPosition:believed.position,playerVelocity:believed.velocity,requested:requested&&distance(aircraft.position,player.position)<AIRCRAFT_LOST_M,terrainHeightAt:sampler,
      // Nobody sees a car in a tunnel from the air, whatever its roof is made of here.
      lineOfSight:(from,to)=>this.route.sample(this.playerPlace.progressM).structure!=='tunnel'&&this.hasLineOfSight(from,{...to,y:to.y+.5})});
    if((aircraft.phase==='departing'||aircraft.phase==='disabled')&&(distance(aircraft.position,player.position)>AIRCRAFT_LOST_M||(aircraft.phase==='departing'&&distance(aircraft.position,aircraft.home)<30&&distance(aircraft.position,player.position)>this.options.visibleRadiusM+100))){record(state,null,'retired','Aircraft left the simulated local area with its final resource record.',aircraft.id);state.helicopter=null;state.nextAircraftS=state.elapsedS+45;}
    this.scene.helicopter=state.helicopter;
  }
  private retire(state:WorldActorsState,actor:WorldGroundActor,detail='Actor departed outside the visible area; no visible vehicle was relocated.'):void {
    const preserved=this.coordinator.unregisterActor(actor.id);if(preserved)actor.vehicle=preserved;
    record(state,actor,'retired',detail);state.retired++;
    state.ground=state.ground.filter(other=>other.id!==actor.id);this.registered.delete(actor.id);this.coasters.delete(actor.id);this.managedTrafficIds.delete(actor.id);this.visible.delete(actor.id);this.laneDrift.delete(actor.id);this.proposedLane.delete(actor.id);this.merging.delete(actor.id);this.nextLaneDecisionS.delete(actor.id);this.signalling.delete(actor.id);this.laneGoals.delete(actor.id);
  }
  synchronize(campaign:CampaignState):void {
    const state=this.attach(campaign);this.coordinator.synchronize(campaign.rivals);
    for(const actor of state.ground)if(actor.kind==='civilian')this.syncTraffic(campaign,actor);
    this.refreshScene(state);
  }
  private events = new DrivingEvents();
  drivingEvent: ReturnType<DrivingEvents['sample']>;
  reset():void {
    this.events=new DrivingEvents();this.drivingEvent=undefined;
    for(const actor of this.registered.values()){const state=this.coordinator.unregisterActor(actor.id);if(state)actor.vehicle=state;}
    this.speedNotice=null;this.registered.clear();this.coasters.clear();this.previousProgress.clear();this.visible.clear();this.managedTrafficIds.clear();this.scene.helicopter=null;this.campaign=null;this.preparedAt=null;this.nearbyPursuers=0;this.airGuidance=false;this.observedRaceIncident=false;this.failingToStop=false;this.seenByPolice=false;this.witness='none';this.publicWitness=false;this.sight.clear();this.laneGoals.clear();this.groundCells.clear();this.lastLookAt=-1;
    // Kept by actor id and drive time: both start again, so an old decision would hold a car in its lane for hours.
    this.laneDrift.clear();this.nextLaneDecisionS.clear();this.signalling.clear();this.proposedLane.clear();
    this.merging.clear();this.nextTurnsS=-1;
  }
  /** What a driver on the road can tell about the police: the cars on the corner map, the helicopter and the wanted level. */
  policeView(campaign:CampaignState):PoliceView{
    const wanted=campaign.pursuit.wanted,at=this.playerPlace.progressM,near=[...this.visible.values()].filter(actor=>actor.kind==='police'&&actor.direction>0&&actor.quarryId===undefined);
    const gap=(actor:WorldGroundActor)=>at-actor.progressM;
    return {pursued:campaign.pursuit.requestedGroundUnits>0,airborne:this.airGuidance,recent:(wanted?.offences??0)>0||(wanted?.graceS??0)>0,
      units:near.filter(actor=>actor.status==='responding').map(actor=>({gapM:gap(actor),topMps:getVehicleDefinition(actor.vehicle.definitionId).stockTopSpeedMps})),
      patrols:near.filter(actor=>actor.status==='patrolling'&&policeMarker(actor)).map(actor=>({gapM:gap(actor)}))};
  }
  replayVehicles():ReplayVehicle[]{
    return [...this.visible.values()].map(actor=>{const v=actor.vehicle;return{id:actor.id,carId:v.definitionId,actorKind:actor.kind,model:actor.model,emergencyLights:actor.emergencyLights,lightPhaseS:actor.lightPhaseS,...(actor.incident||actor.crew?{hazards:true}:{}),x:v.position.x,y:v.position.y,z:v.position.z,heading:v.heading,speedMps:v.speedMps,steer:v.steeringAngleRad,wheelAngle:v.wheels.frontLeft.angleRad,damage:v.damage.body,paint:v.cosmetics.paint,...(v.rotation?{rotation:{...v.rotation}}:{}),wheels:Object.fromEntries(Object.entries(v.wheels).map(([id,w])=>[id,{angleRad:w.angleRad,compressionM:w.compressionM,angularSpeedRad:w.angularSpeedRad}]))};});
  }
  replayAircraft():ReplayAircraft[]{const aircraft=this.scene.helicopter;return aircraft?[{id:aircraft.id,position:{...aircraft.position},velocity:{...aircraft.velocity},heading:aircraft.heading,bankRad:aircraft.bankRad,rotorAngleRad:aircraft.rotorAngleRad,rotorSpeedRadS:aircraft.rotorSpeedRadS,phase:aircraft.phase,searchlight:aircraft.searchlight,lineOfSight:aircraft.lineOfSight}]:[];}
}

/** Strict optional-v1 persistence validation. Scene maps and Rapier handles are never serialized. */
export function validateWorldActors(value: unknown): asserts value is WorldActorsState {
  const object=(item:unknown):item is Record<string,unknown>=>!!item&&typeof item==='object'&&!Array.isArray(item);
  const number=(item:unknown,min=0,max=Number.MAX_SAFE_INTEGER):item is number=>typeof item==='number'&&Number.isFinite(item)&&item>=min&&item<=max;
  const id=(item:unknown):item is string=>typeof item==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(item);
  const vector=(item:unknown,bound=50_000_000):item is Vec3=>object(item)&&[item.x,item.y,item.z].every(component=>number(component,-bound,bound));
  const history=(items:unknown,limit:number):boolean=>Array.isArray(items)&&items.length<=limit&&items.every(item=>object(item)&&id(item.id)&&number(item.timeS)&&['spawn','dispatch','withdrawing','disabled','impact','retired','spawn-blocked','aircraft'].includes(item.kind as string)&&typeof item.detail==='string'&&item.detail.length<=500);
  if(!object(value)||value.schemaVersion!==1||!Array.isArray(value.ground)||value.ground.length>MAX_GROUND||!history(value.history,64))throw new Error('Invalid persistent world actor structure');
  for(const key of ['rng','serial','elapsedS','nextDispatchS','nextAircraftS','retired','rejectedSpawns'])if(!number(value[key]))throw new Error(`Invalid world actor ${key}`);
  if(!Number.isInteger(value.rng)||Number(value.rng)>0xffffffff||!Number.isSafeInteger(value.serial))throw new Error('Invalid world actor identity seed');
  if(value.patrolDueM!==undefined&&!number(value.patrolDueM))throw new Error('Invalid patrol position');
  if(value.called!==undefined&&typeof value.called!=='boolean')throw new Error('Invalid police call state');
  if(value.contact!==undefined){const contact=value.contact;if(!object(contact)||!number(contact.progressM)||!number(contact.lateralM,-1e6,1e6)||!number(contact.speedMps,0,500)||!number(contact.ageS))throw new Error('Invalid police contact');}
  const ids=new Set<string>();
  if(value.strip!==undefined){
    const s=value.strip;
    if(!object(s)||!number(s.station)||!number(s.offset,-40,40)||!number(s.heading,-7,7)||!number(s.expires)||s.pulledM!==undefined&&!number(s.pulledM,0,60)||!vector(s))throw new Error('Invalid strip');
  }
  for(const key of ['nextStripS','nextBlockadeS'] as const)if(value[key]!==undefined&&!number(value[key]))throw new Error(`Invalid police timer ${key}`);
  for(const actor of value.ground){
    if(!object(actor)||!id(actor.id)||ids.has(actor.id)||!['civilian','police'].includes(actor.kind as string)||!Object.hasOwn(MODEL_IDS,String(actor.model)))throw new Error('Invalid persistent ground actor identity');
    ids.add(actor.id);
    const chase=actor.chase;
    if(chase!==undefined&&(!object(chase)||!['report','incident','speeding'].includes(String(chase.reason))||
        !number(chase.beganS)||!number(chase.lastSeenS,-1)||!number(chase.untilS)||!number(chase.gapM,-1e7,1e7)||
        Number(chase.untilS)-Number(chase.beganS)>221))throw new Error('Invalid chase');
    if(actor.restUntilS!==undefined&&!number(actor.restUntilS)||actor.noticed!==undefined&&!['incident','speeding'].includes(String(actor.noticed)))throw new Error('Invalid police reaction');
    if(actor.incident!==undefined){const v=actor.incident;if(!object(v)||!validRecovery(v.recovery)||!validWork(v.worked)||v.clear!==undefined&&typeof v.clear!=='boolean'||v.anchor!==undefined&&(!object(v.anchor)||![v.anchor.x,v.anchor.y,v.anchor.z].every(Number.isFinite))||!number(v.time)||!number(v.station)||!number(v.next)||!number(v.sent,0,15)||!Number.isInteger(v.sent))throw new Error("Invalid response record");}
    if(actor.crew!==undefined){const v=actor.crew;if(!object(v)||v.job!==undefined&&!id(v.job)||v.hooked!==undefined&&typeof v.hooked!=='boolean'||!number(v.time)||!number(v.station)||!number(v.slot,0,3)||!Number.isInteger(v.slot))throw new Error("Invalid responder");}
    if(!validateVehicleState(actor.vehicle)||actor.vehicle.definitionId!==MODEL_IDS[actor.model as WorldActorModel]||!vector(actor.vehicle.position))throw new Error('Invalid persistent ground vehicle');
    if((actor.kind==='police')!==String(actor.model).startsWith('police-')||![1,-1].includes(Number(actor.direction))||!Number.isInteger(actor.lane))throw new Error('Invalid world actor role or lane');
    if(!['cruising','patrolling','responding','withdrawing','disabled'].includes(String(actor.status))||typeof actor.active!=='boolean'||typeof actor.emergencyLights!=='boolean'||actor.transportFarPose!==false||!history(actor.history,8))throw new Error('Invalid persistent ground actor state');
    for(const key of ['progressM','bornS','targetSpeedMps','initialTargetSpeedMps','lastImpactS'])if(!number(actor[key]))throw new Error(`Invalid ground actor ${key}`);
    if(!number(actor.laneOffsetM,-40,40)||!number(actor.lightPhaseS,0,1)||!number(actor.damageRecorded,0,1))throw new Error('Invalid world actor presentation state');
    if(actor.headwayS!==undefined&&!number(actor.headwayS,.2,10))throw new Error('Invalid actor headway');
    if(actor.maxAccelerationMps2!==undefined&&!number(actor.maxAccelerationMps2,0,10))throw new Error('Invalid actor acceleration request');
    if(actor.stopM!==undefined&&!number(actor.stopM))throw new Error('Invalid actor stop marker');
    if(actor.maxThrottle!==undefined&&!number(actor.maxThrottle,0,1))throw new Error('Invalid actor throttle ceiling');
    for(const [key,low,high] of [['cornerGripFraction',0,2],['cornerLimitG',0,2],['brakeGripFraction',0,2],['previewMaxM',0,1000],['boardingS',0,2],['reactS',-1,30],['quarryS',0,600],['noticeS',-120,60],['yieldM',-8,8],['blockMps',0,150],['backToM',-1e6,5e7]] as const)if(actor[key]!==undefined&&!number(actor[key],low,high))throw new Error(`Invalid ground actor ${key}`);
    if(actor.turn!==undefined&&(actor.kind!=='police'||actor.direction!==-1||!['slow','across','back','finish'].includes(String(actor.turn))))throw new Error('Invalid turn');
    if(actor.post!==undefined&&(!object(actor.post)||!number(actor.post.offsetM,-40,40)||!number(actor.post.untilS)||actor.kind!=='police'))throw new Error('Invalid police post');
    if(actor.pullingOut!==undefined&&typeof actor.pullingOut!=='boolean'||actor.waits!==undefined&&typeof actor.waits!=='boolean'||actor.quarryId!==undefined&&(!id(actor.quarryId)||actor.kind!=='police')||actor.parked!==undefined&&typeof actor.parked!=='boolean')throw new Error('Invalid police unit task');
    if(actor.laneLimitsM!==undefined&&(!Array.isArray(actor.laneLimitsM)||actor.laneLimitsM.length!==2||!actor.laneLimitsM.every(value=>number(value,-40,40))))throw new Error('Invalid actor lane limits');
  }
  if(value.helicopter!==null){
    const aircraft=value.helicopter;
    if(!object(aircraft)||!id(aircraft.id)||ids.has(aircraft.id)||!vector(aircraft.position)||!vector(aircraft.home)||!vector(aircraft.velocity,HELICOPTER_LIMITS.speedMps+5))throw new Error('Invalid persistent aircraft pose');
    if(aircraft.lostS!==undefined&&!number(aircraft.lostS,0,1e6))throw new Error('Invalid aircraft search state');
    if(!['arriving','tracking','departing','disabled'].includes(String(aircraft.phase))||typeof aircraft.searchlight!=='boolean'||typeof aircraft.lineOfSight!=='boolean')throw new Error('Invalid persistent aircraft state');
    for(const key of ['elapsedS','nextVisibilityCheckS'])if(!number(aircraft[key]))throw new Error('Invalid aircraft clock');
    if(!number(aircraft.heading,-Math.PI,Math.PI)||!number(aircraft.bankRad,-1,1)||!number(aircraft.rotorAngleRad,0,2*Math.PI)||!number(aircraft.rotorSpeedRadS,0,50)||!number(aircraft.fuelL,0,320)||Math.hypot(aircraft.velocity.x,aircraft.velocity.z)>HELICOPTER_LIMITS.speedMps+.01||Math.abs(aircraft.velocity.y)>HELICOPTER_LIMITS.climbMps+.01)throw new Error('Invalid aircraft motion or resources');
  }
}
