import { Ray } from '@dimforge/rapier3d-compat';
import type { CampaignState, RouteMetadata } from '../race/types';
import type { ReplayAircraft, ReplayVehicle } from '../race/replay';
import type { Vec3, VehicleState } from '../vehicles';
import { createVehicleState, getVehicleDefinition, stepVehicle, validateVehicleState, VEHICLE_FIXED_DT } from '../vehicles';
import type { WorldRoute } from '../world/route';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import { clamp, nextRandom } from '../race/random';
import { PhysicalAgentCoordinator, lateralOf, plausibleProgressStep, routeFollowingControl } from './physical-agents';
import type { PhysicalAgentContext, PhysicalRouteActor, RouteFollowerObstacle } from './physical-agents';
import { DEFAULT_TRAFFIC_LANES, isDividedLaneGraph, retireTrafficAgent } from './traffic';
import { carriagewayLayout, crossSection, twoWayLaneCentres, undividedSection } from '../world/carriageway';
import { oppositeAt } from '../world/medians';
import { borderLane, corridorNear, fastestTrafficMps, onSectionLanes, passingLaneOpen, sectionLaneOffset, sectionLanes, sectionOtherLimits, sectionOwnSide } from './section-lanes';
import type { TrafficAgent, TrafficLane } from './traffic';
import { createHelicopter, stepHelicopter } from './helicopter';
import type { HelicopterState } from './helicopter';
import { PURSUIT_PRESETS } from './pursuit';
import { assignRoles, chaseSpeedMps, contactEstimate, easeLateral, mayPaceLane, pickLane, reactionS, sightRangeM, unitHash, yieldNoticeM, yieldOffsetM } from './police-driving';
import type { PoliceContact, PoliceRole } from './police-driving';
export type { HelicopterState } from './helicopter';
export type WorldActorModel = 'sedan' | 'estate' | 'van' | 'truck' | 'police-sedan' | 'police-electric';
export interface WorldActorHistory {
  timeS: number; id: string; kind: 'spawn' | 'dispatch' | 'withdrawing' | 'disabled' | 'impact' | 'retired' | 'spawn-blocked' | 'aircraft'; detail: string;
}
export interface WorldGroundActor extends PhysicalRouteActor {
  model: WorldActorModel;
  status: 'cruising' | 'patrolling' | 'responding' | 'withdrawing' | 'disabled';
  lane: number; bornS: number; emergencyLights: boolean; lightPhaseS: number;
  initialTargetSpeedMps: number; damageRecorded: number; lastImpactS: number;
  history: WorldActorHistory[];
  /** Police: seconds until this driver acts on a call; absent when there is none to act on. */
  reactS?: number;
  /** Police: the racer this unit is chasing instead of the player, and how long it has been at it. */
  quarryId?: string; quarryS?: number;
  /** Police on patrol: seconds a speeding racer has been in view (negative: not interested again yet). */
  noticeS?: number;
  /** Police: parked on the outside shoulder, watching the road. */
  parked?: boolean;
  /** Civilians: metres this driver has moved over to let a siren past. */
  yieldM?: number;
}
export interface WorldActorsState {
  schemaVersion: 1; rng: number; serial: number; elapsedS: number; nextDispatchS: number; nextAircraftS: number;
  ground: WorldGroundActor[]; helicopter: HelicopterState | null;
  retired: number; rejectedSpawns: number; history: WorldActorHistory[];
  /** Where the police last had the player, kept while units are called. */
  contact?: PoliceContact;
  /** Whether units were called on the last tick; the first call after a quiet spell takes time to be answered. */
  called?: boolean;
}
/** Stable live map: only actual promoted rigid bodies appear here. */
export interface WorldActorScene { ground: ReadonlyMap<string, WorldGroundActor>; helicopter: HelicopterState | null }
export interface WorldActorOptions {
  visibleRadiusM?: number; spawnRadiusM?: number; retirementRadiusM?: number;
  terrainHeightAt?: (x: number, z: number) => number | undefined;
}
const MODEL_IDS: Record<WorldActorModel, string> = { sedan: 'traffic-sedan', estate: 'traffic-estate', van: 'traffic-van', truck: 'traffic-truck', 'police-sedan': 'police-sedan', 'police-electric': 'police-electric' };
const MAX_GROUND = 102;
/** Sideways speed of a civilian's lane change: about three seconds across a 3.6 m lane. */
const TRAFFIC_LANE_CHANGE_MPS = 1.2;
const LOST_ACTOR_CLEARANCE_M = 20;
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
/** Seconds after a call before the first extra unit joins from out of view, and between later ones. */
const RESPONSE_TIMING = { relaxed: { firstS: 14, nextS: 16 }, balanced: { firstS: 10, nextS: 12 }, relentless: { firstS: 7, nextS: 8 } } as const;
/** A unit follows a speeding racer for this long at most, then goes back to its patrol. */
const RIVAL_CHASE_S = 45, RIVAL_NOTICE_S = 2;
/** What a responding unit plans with in bends and on the brakes; the tyres themselves are everyone's. */
const PURSUIT_GRIP = { cornerGripFraction: .62, cornerLimitG: .68, brakeGripFraction: .5, previewMaxM: 340 } as const;
interface Quarry { id: string; progressM: number; lateralM: number; speedMps: number; inSight: boolean }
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
  private readonly laneDrift = new Map<string, number>();
  /** Beyond Banff: how far each civilian still is from the lane it is moving into; the lanes themselves move where the road opens. */
  private readonly laneShift = new Map<string, number>();
  private readonly nextLaneDecisionS = new Map<string, number>();
  private readonly signalling = new Map<string, { side: 'left' | 'right'; untilS: number }>();
  nearbyPursuers = 0;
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
    for (const actor of state.ground) if (!this.registered.has(actor.id)) {
      this.coordinator.registerActor(actor);this.registered.set(actor.id, actor);
      if (actor.kind === 'civilian') this.managedTrafficIds.add(actor.id);
    }
    this.scene.helicopter = state.helicopter;
    return state;
  }
  private lanes(metadata: RouteMetadata): readonly TrafficLane[] { return metadata.trafficLanes ?? DEFAULT_TRAFFIC_LANES; }
  private laneOffset(lane: TrafficLane, metadata: RouteMetadata, progressM: number): number {
    if (onSectionLanes(this.route, progressM)) return sectionLaneOffset(this.route, lane, progressM);
    const divided = isDividedLaneGraph(this.lanes(metadata));
    // A vehicle still on the two-way road before Banff behind a player who is past it.
    if (divided && lane.direction > 0 && this.beforeBanff(progressM)) return twoWayLaneCentres(this.route.sample(progressM).width).ours[0]!;
    const peers = this.lanes(metadata).filter(item => item.direction === lane.direction).sort((a,b) => a.id-b.id);
    if (divided && !(lane.direction < 0 && lane.carriageway === undefined)) {
      // Lanes are counted from the right (slow) lane of their own carriageway. The other
      // direction's carriageway is the mirror image of this one across the median barrier.
      const width = this.route.sample(progressM).width, layout = carriagewayLayout(width);
      const centre = layout.laneCentresM[Math.min(layout.lanes - 1, Math.max(0, peers.findIndex(item => item.id === lane.id)))]!;
      return lane.carriageway === 'opposite' ? oppositeAt(this.route, progressM, width).centreM - centre : centre;
    }
    if (this.route.twoWayAt(progressM)) {
      // Two-way undivided road: each direction keeps to its own side of the centre line.
      const two = twoWayLaneCentres(this.route.sample(progressM).width), side = lane.direction > 0 ? two.ours : two.theirs;
      return side[Math.min(side.length - 1, Math.max(0, peers.findIndex(item => item.id === lane.id)))]!;
    }
    const halfWidth = this.route.sample(progressM).width * .5;
    return lane.direction * Math.min(halfWidth - .3, (Math.max(0, peers.findIndex(item=>item.id===lane.id)) + .5) * Math.min(lane.widthM, halfWidth / Math.max(1,peers.length)));
  }
  /** On the last kilometres of two-way road before the sections that open into divided ones. */
  private beforeBanff(progressM: number): boolean { return this.route.twoWayAt(progressM) && !onSectionLanes(this.route, progressM) && corridorNear(this.route, progressM); }
  /** Lateral range of a lane target: the other carriageway's lanes, or this carriageway plus its outside paved shoulder for a responding unit. */
  private laneLimits(lane: TrafficLane | undefined, progressM: number, widthM: number, shoulder = false): [number, number] | undefined {
    if (onSectionLanes(this.route, progressM)) {
      if (lane?.carriageway === 'opposite') return sectionOtherLimits(this.route, progressM, widthM);
      if (!shoulder) return undefined;
      const own = sectionOwnSide(this.route, progressM);
      return [own.leftM + widthM / 2 + .2, own.pavedRightM - widthM / 2 - .3];
    }
    const width = this.route.sample(progressM).width;
    if (lane?.carriageway === 'opposite') { const o = oppositeAt(this.route, progressM, width); return [o.pavedOuterM + widthM / 2 + .3, o.pavedInnerM - widthM / 2 - .3]; }
    if (!shoulder) return undefined;
    if (this.route.twoWayAt(progressM)) {
      // This side of the centre line and its paved shoulder: a responding unit never takes the opposing lane.
      const two = twoWayLaneCentres(width);
      return [two.centreLineM + widthM / 2 + .2, undividedSection(width).pavedRightM - widthM / 2 - .3];
    }
    const c = crossSection(width);
    return [c.leftEdgeM + widthM / 2 + .2, c.pavedRightM - widthM / 2 - .3];
  }
  /** The other carriageway is modelled only where the route draws it (not in tunnels or exclusions). */
  private laneAvailable(lane: TrafficLane, progressM: number): boolean {
    // Beyond Banff the other direction has a lane everywhere. A two-way section's oncoming lane ends at Banff (section-lanes.ts).
    if (onSectionLanes(this.route, progressM)) return lane.direction > 0 || lane.carriageway === 'opposite';
    return lane.carriageway !== 'opposite' || [0, 60, 120].every(d => this.route.hasOppositeCarriageway(clamp(progressM + d * lane.direction, 0, this.route.length)));
  }
  private createGround(state: WorldActorsState, model: WorldActorModel, id: string, lane: TrafficLane, progressM: number, metadata: RouteMetadata, speedMps: number, traffic?: TrafficAgent, parkedOffsetM?: number): WorldGroundActor | null {
    const def = getVehicleDefinition(MODEL_IDS[model]), sample = this.route.sample(progressM), offset = parkedOffsetM ?? this.laneOffset(lane,metadata,progressM);
    const fits = parkedOffsetM !== undefined ? true : lane.carriageway === 'opposite' ? this.laneAvailable(lane, progressM) : Math.abs(offset) + def.widthM * .5 + .1 <= sample.width * .5;
    if (!fits || progressM < def.lengthM || progressM > this.route.length - def.lengthM || state.ground.length >= MAX_GROUND) return null;
    // Beyond Banff the other carriageway can lie 85 m to the side, where the road is metres higher or lower in the race's frame.
    const vehicle = createVehicleState(def, { x: sample.x + Math.cos(sample.heading) * offset, y: sample.y + ROAD_SURFACE_RISE_M + def.cogHeightM + this.route.levelRise(sample, offset), z: sample.z - Math.sin(sample.heading) * offset });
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
      ...(lane.carriageway==='opposite'?{laneLimitsM:this.laneLimits(lane,progressM,def.widthM)}:{}), ...(parkedOffsetM!==undefined?{parked:true}:{}) };
    const player = this.coordinator.physics.state;
    const overlaps = (other:VehicleState) => { const d=getVehicleDefinition(other.definitionId);return distance(vehicle.position,other.position)<Math.hypot(def.lengthM,def.widthM)*.5+Math.hypot(d.lengthM,d.widthM)*.5+1; };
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
  /** This direction's lane centres, the line on their left and the right-hand paved edge. */
  private ownSide(progressM: number, widthM = this.route.sample(progressM).width): { centresM: number[]; pavedRightM: number } {
    if (onSectionLanes(this.route, progressM)) return sectionOwnSide(this.route, progressM);
    return this.route.twoWayAt(progressM) ? { centresM: twoWayLaneCentres(widthM).ours, pavedRightM: undividedSection(widthM).pavedRightM }
      : { centresM: carriagewayLayout(widthM).laneCentresM, pavedRightM: crossSection(widthM).pavedRightM };
  }
  /** Where a patrol car could stand and watch: a full paved shoulder on open road, off bridges and out of tunnels. */
  private shoulderSpot(progressM:number,widthM:number):number|undefined{
    if(this.route.twoWayAt(progressM))return undefined;
    for(const d of [-30,0,60,120])if(!['road','unknown'].includes(this.route.sample(clamp(progressM+d,0,this.route.length)).structure??'road'))return undefined;
    return this.ownSide(progressM).pavedRightM-widthM/2-.35;
  }
  private spawnPolice(campaign:CampaignState,state:WorldActorsState,context:PhysicalAgentContext):void {
    if(campaign.mode!=='campaign')return;
    const called=campaign.pursuit.requestedGroundUnits>0,timing=RESPONSE_TIMING[campaign.pursuit.difficulty];
    // A new call is answered after a while, neither at once nor when the next routine patrol would have come by.
    if(called&&state.called===false)state.nextDispatchS=state.elapsedS+timing.firstS;
    state.called=called;
    if(state.elapsedS<state.nextDispatchS||campaign.pursuit.stage==='caught')return;
    const police=state.ground.filter(actor=>actor.kind==='police'&&actor.status!=='disabled'&&(actor.status!=='withdrawing'||actor.reactS!==undefined));
    const requested=Math.min(PURSUIT_PRESETS[campaign.pursuit.difficulty].maximumUnits,Math.max(1,campaign.pursuit.requestedGroundUnits));
    const lost=called&&!!state.contact&&!contactEstimate(state.contact).fresh,speed=Math.abs(this.coordinator.physics.state.speedMps);
    const behind=police.filter(actor=>(context.playerProgressM-actor.progressM)*actor.direction>0).length;
    // A slow or stopped player with every unit in front: one more comes up from behind, or nobody would reach them.
    const strayed=called&&!lost&&police.length>0&&behind===0&&speed<15;
    if(police.length>=(strayed?PURSUIT_PRESETS[campaign.pursuit.difficulty].maximumUnits+1:requested))return;
    state.nextDispatchS=state.elapsedS+(called?timing.nextS:90);
    const model:WorldActorModel=random(state)<.45?'police-electric':'police-sedan',park=random(state)<.5;
    // On a divided highway every unit uses this carriageway. Ambient patrols, and responses to a
    // player faster than a patrol car, enter ahead and are caught up with; others close from behind.
    const lanes=this.lanes(context.routeMetadata),divided=isDividedLaneGraph(lanes),def=getVehicleDefinition(MODEL_IDS[model]);
    // Nobody can see the player: more units only help further along the road, where the player was heading.
    const aheadFirst=divided&&(!called||lost||speed>def.stockTopSpeedMps*.8||behind>0);
    // A patrol behind a player who is already faster than it would never be met.
    const signs=aheadFirst?(lost||!called&&speed>25?[1,1,1,1]:[1,-1,1,-1]):[-1,1,-1,1];
    const offsets=signs.map((sign,index)=>sign*(this.options.spawnRadiusM+index*85));
    for(const offset of offsets){
      const progress=context.playerProgressM+offset;if(progress<20||progress>Math.min(this.route.length,context.routeMetadata.availableLengthM)-20)continue;
      // Called units join the player's own direction; an ambient patrol on a two-way road may be oncoming.
      const lane=divided?lanes.filter(item=>item.direction===1).sort((a,b)=>a.id-b.id)[0]:lanes.find(item=>item.direction===(offset<0||called&&this.route.twoWayAt(progress)?1:-1));if(!lane)continue;
      const point=this.route.sample(progress);if(distance(point,this.coordinator.physics.state.position)<this.options.visibleRadiusM+100)continue;
      const spot=park&&!called&&divided&&offset>0?this.shoulderSpot(progress,def.widthM):undefined;
      const actor=this.createGround(state,model,`police-${state.serial+1}`,lane,progress,context.routeMetadata,spot===undefined?lane.speedLimitMps:0,undefined,spot);
      if(actor){state.serial++;if(spot===undefined)actor.targetSpeedMps=actor.initialTargetSpeedMps;actor.status=called?'responding':'patrolling';actor.emergencyLights=called;return;}
    }
    state.rejectedSpawns++;record(state,null,'spawn-blocked','No unobstructed out-of-view source road position was available.','police-dispatch');
  }
  beforePhysics(campaign:CampaignState,context:PhysicalAgentContext):void {
    if(this.preparedAt!==null)throw new Error('World actors already prepared');
    const state=this.attach(campaign);state.elapsedS=campaign.elapsedS;
    const trafficIds=new Set(campaign.traffic.agents.map(item=>item.id)),divided=isDividedLaneGraph(this.lanes(context.routeMetadata));
    const body=this.coordinator.physics.state,projection=this.route.project(body.position.x,body.position.z,context.playerProgressM,350);
    const called=campaign.mode==='campaign'&&campaign.pursuit.requestedGroundUnits>0;
    // Units drive to where the police have the player, not to where the player is. The call itself gives a first position.
    if(called)state.contact??={progressM:projection.chainage,lateralM:projection.lateral,speedMps:Math.max(0,body.speedMps),ageS:0};else delete state.contact;
    const estimate=state.contact?contactEstimate(state.contact):null;
    // While somebody has eyes on the player the position is current; afterwards it is the last one carried forward.
    const player:Quarry=estimate&&!estimate.fresh?{id:'player',progressM:clamp(estimate.progressM,0,this.route.length),lateralM:estimate.lateralM,speedMps:estimate.speedMps,inSight:false}
      :{id:'player',progressM:projection.chainage,lateralM:projection.lateral,speedMps:Math.max(0,body.speedMps),inSight:true};
    const roles=assignRoles(state.ground.filter(actor=>actor.kind==='police'&&actor.status==='responding'&&actor.direction>0&&actor.quarryId===undefined&&!actor.vehicle.destroyed).map(actor=>({id:actor.id,gapM:player.progressM-actor.progressM})),player.inSight&&campaign.pursuit.heat>=50);
    const sirens=state.ground.filter(actor=>actor.kind==='police'&&actor.emergencyLights&&actor.status==='responding'&&this.coordinator.states.has(actor.id));
    // Other road users as the route followers see them, for civilians deciding whether a lane is clear.
    const snapshot=divided||state.ground.some(actor=>actor.kind==='civilian'&&onSectionLanes(this.route,actor.progressM))?this.obstacleSnapshot(campaign,context):[];
    for(const actor of [...state.ground]) {
      const separation=distance(actor.vehicle.position,this.coordinator.physics.state.position);
      const noSource=actor.kind==='civilian'&&!trafficIds.has(actor.id);
      if((noSource||actor.kind==='police'||actor.status==='withdrawing'||actor.status==='disabled')&&separation>this.options.retirementRadiusM){this.retire(state,actor);continue;}
      if(actor.vehicle.destroyed||(actor.vehicle.fuelL<=0&&actor.vehicle.batteryKwh<=0&&Math.abs(actor.vehicle.speedMps)<.3)){
        if(actor.status!=='disabled')record(state,actor,'disabled','Vehicle remains in place after damage or depleted energy.');actor.status='disabled';actor.targetSpeedMps=0;actor.emergencyLights=false;
      } else if(actor.kind==='police'){
        const old=actor.status;
        if(actor.quarryId!==undefined)this.stepRivalChase(campaign,state,actor,called,separation);
        const mine=actor.quarryId===undefined;
        // An oncoming unit on an undivided road that has passed the player turns away; a unit on the
        // player's own carriageway keeps pursuing whether it is ahead or behind.
        if(campaign.mode!=='campaign'||(actor.status==='responding'&&mine&&!called)||(actor.status==='responding'&&actor.direction<0&&(actor.progressM-context.playerProgressM)*actor.direction>80))actor.status='withdrawing';
        else if(called&&campaign.pursuit.stage!=='caught'&&(actor.status==='patrolling'||(actor.status==='withdrawing'&&actor.direction>0&&separation<1500))){
          // The driver takes a moment to act: longer over the radio than with the car right there.
          actor.reactS=(actor.reactS??reactionS(actor.id,this.sight.get(actor.id)===true))-VEHICLE_FIXED_DT;
          if(actor.reactS<=0){delete actor.reactS;actor.status='responding';record(state,actor,'dispatch','The driver answered the call and switched the lights on.');}
        } else if(!called)delete actor.reactS;
        if(old!==actor.status&&actor.status==='withdrawing')record(state,actor,'withdrawing','Fictional response ended; the existing vehicle continues away.');
        actor.emergencyLights=actor.status==='responding';
        const rival=actor.quarryId===undefined?undefined:campaign.rivals.find(item=>item.id===actor.quarryId);
        if(actor.status==='responding'&&actor.direction>0)this.pursue(actor,state,rival?{id:rival.id,progressM:rival.progressM,lateralM:this.coordinator.obstacles.find(item=>item.id===rival.id)?.laneOffsetM??0,speedMps:Math.max(0,rival.speedMps),inSight:true}:player,rival?{role:'tail',rank:0}:roles.get(actor.id)??{role:'support',rank:2},separation);
        else this.patrol(actor);
        if(campaign.pursuit.stage==='caught')actor.targetSpeedMps=0;
      }
      let lane=this.lanes(context.routeMetadata).find(item=>item.id===actor.lane);
      // At Banff the lanes change with the section the player is on; a vehicle keeps to those of its own.
      if(!lane||lane.direction!==actor.direction)lane=borderLane(this.route,actor.progressM,actor.lane,actor.direction,context.routeMetadata.roadSpeedMps??27.8);
      if(!lane||lane.direction!==actor.direction){actor.targetSpeedMps=0;if(actor.status!=='disabled')record(state,actor,'disabled','Source lane no longer available; vehicle stopped without relocation.');actor.status='disabled';continue;}
      if(actor.kind==='civilian'&&onSectionLanes(this.route,actor.progressM)){this.driveSection(actor,lane,context.routeMetadata,snapshot,sirens,state.elapsedS);continue;}
      if((divided||this.route.twoWayAt(actor.progressM))&&actor.kind==='civilian'){
        // Keep to the same lane through tapers, where the carriageway width (and the other carriageway's position) changes.
        const def=getVehicleDefinition(actor.vehicle.definitionId),ahead=clamp(actor.progressM+actor.direction*25,0,this.route.length);
        // Realistic lane use on a divided highway: pass a slower vehicle on the left when the lane is clear, move back
        // right once it can, signalling first, and drift across over about three seconds rather than jumping.
        if(divided&&lane.carriageway!=='opposite'&&actor.status==='cruising'&&!actor.yieldM&&!this.beforeBanff(actor.progressM)){
          const next=this.laneChoice(actor,lane,context.routeMetadata,snapshot,state.elapsedS);
          if(next!==lane){actor.lane=next.id;lane=next;}
        }
        const goal=this.laneOffset(lane,context.routeMetadata,ahead),last=this.laneDrift.get(actor.id),step=TRAFFIC_LANE_CHANGE_MPS*VEHICLE_FIXED_DT;
        const base=last===undefined||actor.kind!=='civilian'?goal:last+clamp(goal-last,-step,step);
        actor.laneOffsetM=base;this.laneDrift.set(actor.id,base);
        if(lane.carriageway!=='opposite'&&actor.status!=='disabled')this.giveWay(actor,base,ahead,def.widthM,sirens);
        if(lane.carriageway==='opposite'){
          actor.laneLimitsM=this.laneLimits(lane,ahead,def.widthM);
          // Where the other carriageway is not modelled (tunnels) the unseen vehicle leaves the simulation.
          if(!this.laneAvailable(lane,actor.progressM)){
            if(separation>this.options.visibleRadiusM){this.retire(state,actor,'The other carriageway is not modelled here; the unseen vehicle left the simulation.');retireTrafficAgent(campaign.traffic,actor.id);continue;}
            actor.targetSpeedMps=0;
          } else if(actor.status!=='disabled')actor.targetSpeedMps=actor.initialTargetSpeedMps;
        }
      }
    }
    for(const traffic of campaign.traffic.agents){
      if(this.registered.has(traffic.id))continue;
      const lane=this.lanes(context.routeMetadata).find(item=>item.id===traffic.lane&&item.direction===traffic.direction);if(!lane||!this.laneAvailable(lane,traffic.progressM))continue;
      // Legacy/new traffic is converted once, out of view. Existing saved world actors never reconstruct their pose.
      if(distance(this.route.sample(traffic.progressM),this.coordinator.physics.state.position)<this.options.visibleRadiusM+50)continue;
      this.createGround(state,traffic.kind,traffic.id,lane,traffic.progressM,context.routeMetadata,traffic.speedMps,traffic);
    }
    this.spawnPolice(campaign,state,context);
    this.previousProgress.clear();for(const actor of this.registered.values())this.previousProgress.set(actor.id,actor.progressM);
    this.preparedAt=this.coordinator.physics.state.elapsedS;
  }
  /**
   * A civilian on a section beyond Banff: keeps to its lane as the road opens and closes around it, passes slower
   * vehicles where there is a passing lane, and is out of that lane before it ends.
   */
  private driveSection(actor:WorldGroundActor,lane:TrafficLane,metadata:RouteMetadata,snapshot:readonly RouteFollowerObstacle[],sirens:readonly WorldGroundActor[],elapsedS:number):void{
    const def=getVehicleDefinition(actor.vehicle.definitionId),ahead=clamp(actor.progressM+actor.direction*25,0,this.route.length);
    let ending=false;
    if(actor.status==='cruising'&&!actor.yieldM){
      const open=(this.nextLaneDecisionS.get(actor.id)??0)>elapsedS||passingLaneOpen(this.route,actor.progressM,actor.direction),passing=lane.id===1||lane.id===3;
      ending=passing&&!passingLaneOpen(this.route,actor.progressM,actor.direction);
      const next=this.laneChoice(actor,lane,metadata,snapshot,elapsedS,{lanes:sectionLanes((metadata.roadSpeedMps??27.8)*3.6),open:open&&!ending});
      if(next!==lane){this.laneShift.set(actor.id,(this.laneShift.get(actor.id)??0)+this.laneOffset(lane,metadata,ahead)-this.laneOffset(next,metadata,ahead));actor.lane=next.id;lane=next;ending=false;}
    }
    const goal=this.laneOffset(lane,metadata,ahead),step=TRAFFIC_LANE_CHANGE_MPS*VEHICLE_FIXED_DT,last=this.laneShift.get(actor.id)??clamp(actor.laneOffsetM-goal,-6,6);
    const shift=Math.abs(last)<=step?0:last-Math.sign(last)*step,base=goal+shift;
    this.laneShift.set(actor.id,shift);this.laneDrift.set(actor.id,base);actor.laneOffsetM=base;
    if(actor.status==='disabled')return;
    // Its own speed, held back where the next section's limit is lower and while it still has to leave an ending lane.
    const posted=metadata.roadSpeedAt?.(actor.progressM),pace=(posted===undefined?1:Math.min(1,fastestTrafficMps(posted)/Math.max(1,actor.initialTargetSpeedMps)))*(ending?.88:1);
    actor.targetSpeedMps=actor.initialTargetSpeedMps*pace;
    if(lane.carriageway!=='opposite'||this.route.undividedAt(actor.progressM))this.giveWay(actor,base,ahead,def.widthM,sirens,pace);
    if(lane.carriageway==='opposite'&&!actor.yieldM){
      const [low,high]=this.laneLimits(lane,ahead,def.widthM)!;
      actor.laneLimitsM=[Math.min(low,base),Math.max(high,base)];
    }
  }
  /** Fictional pursuit driving for a unit on the player's carriageway (src/ai/police-driving.ts). It only
   * chooses a lane and a speed request; the shared tyre model, its own power and grip decide what it achieves. */
  private pursue(actor:WorldGroundActor,state:WorldActorsState,quarry:Quarry,part:{role:PoliceRole;rank:number},separationM:number):void{
    const def=getVehicleDefinition(actor.vehicle.definitionId),speed=Math.max(0,actor.vehicle.speedMps),gap=quarry.progressM-actor.progressM;
    const centres=this.ownSide(actor.progressM).centresM;
    const obstacles=this.coordinator.obstacles,lateral=obstacles.find(item=>item.id===actor.id)?.laneOffsetM??actor.laneOffsetM;
    const quarryState=quarry.id==='player'?this.coordinator.physics.state:this.coordinator.states.get(quarry.id);
    const bumpers=(def.lengthM+(quarryState?getVehicleDefinition(quarryState.definitionId).lengthM:4.9))/2;
    actor.maxThrottle=1;actor.maxAccelerationMps2=6;actor.laneLimitsM=this.laneLimits(undefined,actor.progressM,def.widthM,true);Object.assign(actor,PURSUIT_GRIP);delete actor.parked;
    actor.targetSpeedMps=chaseSpeedMps({role:part.role,rank:part.rank,gapM:gap,bumpersM:bumpers,speedMps:speed,quarryMps:quarry.speedMps,topMps:def.stockTopSpeedMps,patrolMps:actor.initialTargetSpeedMps,inSight:quarry.inSight});
    actor.headwayS=gap>0?.8:1.25;
    const nearest=(offset:number)=>centres.reduce((best,centre)=>Math.abs(centre-offset)<Math.abs(best-offset)?centre:best,centres[0]!),lane=centres.indexOf(nearest(quarry.lateralM));
    // Beside the car being chased a unit holds its line instead of steering into its door.
    const beside=Math.abs(gap)<15&&quarry.speedMps>3,chosen=this.laneGoals.get(actor.id),now=state.elapsedS;
    let goal=actor.laneOffsetM;
    if(beside)this.laneGoals.delete(actor.id);
    else if(chosen&&now>=chosen.atS&&now-chosen.atS<.1-1e-9)goal=chosen.goalM;
    else {
      goal=centres[0]!;
      if(gap>0)goal=gap>260||!quarry.inSight?centres.at(-1)!:part.role==='wing'&&centres.length>1?centres[lane+1]??centres[lane-1]!:quarry.lateralM;
      else if(part.role==='pace'&&mayPaceLane(-gap,quarry.speedMps,speed))goal=quarry.lateralM;
      goal=pickLane({id:actor.id,progressM:actor.progressM,lateralM:lateral,speedMps:speed,widthM:def.widthM,lengthM:def.lengthM,goalM:goal,lanesM:centres,...(speed<25&&actor.laneLimitsM?{shoulderM:actor.laneLimitsM[1]}:{}),
        horizonM:gap>0?Math.max(10,gap-bumpers-8):260,topMps:Math.min(def.stockTopSpeedMps,Math.max(actor.targetSpeedMps,quarry.speedMps)),quarryId:quarry.id},obstacles);
      this.laneGoals.set(actor.id,{goalM:goal,atS:now});
    }
    actor.laneOffsetM=easeLateral(actor.laneOffsetM,goal,speed,VEHICLE_FIXED_DT);
    // Out of sight and without a body (no road surface is installed there): keep out of view behind the player
    // rather than drawing level unseen. It joins again, as a visible car, only from beyond the view distance.
    if(!this.coordinator.states.has(actor.id)&&quarry.id==='player'&&separationM<this.coordinator.options.promotionRadiusM){
      const player=Math.max(0,this.coordinator.physics.state.speedMps),hold=this.coordinator.options.visibleRadiusM+40;
      if(separationM<hold)actor.targetSpeedMps=gap>0?Math.min(actor.targetSpeedMps,player*.85):Math.min(def.stockTopSpeedMps,player*1.05);
      else if(gap>0)actor.targetSpeedMps=Math.min(actor.targetSpeedMps,player+4);
    }
  }
  /** Ordinary driving for a unit with nothing to do: patrol pace in the slow lane, or standing on the shoulder. */
  private patrol(actor:WorldGroundActor):void{
    const def=getVehicleDefinition(actor.vehicle.definitionId),near=this.route.twoWayAt(actor.progressM);
    actor.headwayS=1.25;actor.maxAccelerationMps2=2.5;actor.maxThrottle=.75;for(const key of ['cornerGripFraction','cornerLimitG','brakeGripFraction','previewMaxM'] as const)delete actor[key];
    if(actor.parked){actor.targetSpeedMps=0;actor.laneLimitsM=this.laneLimits(undefined,actor.progressM,def.widthM,true);return;}
    actor.targetSpeedMps=actor.initialTargetSpeedMps;
    if(actor.direction<0||!(near||this.route.hasOppositeCarriageway(actor.progressM))){delete actor.laneLimitsM;return;}
    const centre=this.ownSide(actor.progressM).centresM[0]!;
    actor.laneOffsetM=easeLateral(actor.laneOffsetM,centre,actor.vehicle.speedMps,VEHICLE_FIXED_DT);
    if(Math.abs(actor.laneOffsetM-centre)<.3)delete actor.laneLimitsM;else actor.laneLimitsM=this.laneLimits(undefined,actor.progressM,def.widthM,true);
  }
  /** A unit after a speeding racer goes back to its patrol when the player becomes the call, the racer is gone or time is up. */
  private stepRivalChase(campaign:CampaignState,state:WorldActorsState,actor:WorldGroundActor,called:boolean,separationM:number):void{
    const rival=campaign.rivals.find(item=>item.id===actor.quarryId);actor.quarryS=(actor.quarryS??0)+VEHICLE_FIXED_DT;
    const gap=rival?rival.progressM-actor.progressM:Infinity;
    if(rival&&['racing','servicing'].includes(rival.status)&&actor.quarryS<RIVAL_CHASE_S&&gap<600&&gap>-120&&!(called&&separationM<900)&&campaign.pursuit.stage!=='caught')return;
    record(state,actor,'withdrawing',called?'The unit left a racer to answer the call about the player.':'The unit lost a racer and went back on patrol.');
    delete actor.quarryId;delete actor.quarryS;actor.noticeS=-60;actor.status='patrolling';
  }
  /** An ordinary driver hearing a siren behind eases off and moves over, then moves back once the units are past. */
  private giveWay(actor:WorldGroundActor,base:number,aheadM:number,widthM:number,sirens:readonly WorldGroundActor[],pace=1):void{
    const notice=yieldNoticeM(actor.id),coming=sirens.some(unit=>{const back=(actor.progressM-unit.progressM)*actor.direction;return unit.direction===actor.direction?back>-14&&back<notice:back<0&&back>-notice;});
    if(!coming&&!actor.yieldM){delete actor.yieldM;delete actor.laneLimitsM;actor.targetSpeedMps=actor.initialTargetSpeedMps*pace;return;}
    const {centresM:centres,pavedRightM:edge}=onSectionLanes(this.route,actor.progressM)?sectionOwnSide(this.route,aheadM):this.ownSide(actor.progressM,this.route.sample(aheadM).width);
    // Works in the driver's own frame: positive is towards their right-hand edge.
    const side=actor.direction;
    const clearTo=(offset:number)=>!this.coordinator.obstacles.some(other=>other.id!==actor.id&&Math.abs(other.laneOffsetM-offset)<(other.widthM+widthM)/2+.4&&other.progressM-actor.progressM<16&&other.progressM-actor.progressM>-14-Math.max(0,other.speedMps-actor.vehicle.speedMps)*2.5);
    const current=(actor.yieldM??0),goal=coming?side*yieldOffsetM({baseM:side*base,slowLaneM:side>0?centres[0]!:side*base,pavedRightM:edge,widthM,slowLaneClear:side>0&&clearTo(centres[0]!)}):Math.abs(current)<2||clearTo(base)?0:current;
    actor.yieldM=easeLateral(current,goal,Math.min(8,actor.vehicle.speedMps),VEHICLE_FIXED_DT);if(!coming&&Math.abs(actor.yieldM)<.02)delete actor.yieldM;
    actor.laneOffsetM=base+(actor.yieldM??0);
    if(side>0)actor.laneLimitsM=this.laneLimits(undefined,actor.progressM,widthM,true);else actor.laneLimitsM=[-edge+widthM/2+.3,side*centres[0]!+1];
    // A driver still in the way in the passing lane keeps moving until the slow lane is free.
    actor.targetSpeedMps=actor.initialTargetSpeedMps*(coming?Math.abs(goal)>.2?.72:1:1);
  }
  /**
   * Lane a civilian on this carriageway drives in next: the next lane left to pass a slower vehicle ahead (one more than
   * 2.5 m/s below what this driver wants, within a few seconds), when that lane is clear behind and ahead and moving
   * faster; back to the right once that lane is clear and nothing there would slow it down. Decided at most once a
   * second, and not again for several seconds after a change.
   */
  private laneChoice(actor:WorldGroundActor,lane:TrafficLane,metadata:RouteMetadata,snapshot:readonly RouteFollowerObstacle[],elapsedS:number,section?:{lanes:readonly TrafficLane[];open:boolean}):TrafficLane{
    if((this.nextLaneDecisionS.get(actor.id)??0)>elapsedS)return lane;
    this.nextLaneDecisionS.set(actor.id,elapsedS+1);
    const peers=(section?.lanes??this.lanes(metadata)).filter(item=>item.direction===lane.direction&&item.carriageway===lane.carriageway).sort((a,b)=>a.id-b.id);
    const index=peers.findIndex(item=>item.id===lane.id),left=section&&!section.open?undefined:peers[index+1],right=peers[index-1];
    if(!left&&!right)return lane;
    const speed=Math.max(0,actor.vehicle.speedMps),wanted=actor.initialTargetSpeedMps,direction=actor.direction;
    const others=snapshot.filter(other=>other.id!==actor.id&&other.direction===direction);
    const offsetOf=(item:TrafficLane)=>this.laneOffset(item,metadata,actor.progressM);
    const inLane=(other:RouteFollowerObstacle,offset:number)=>Math.abs(other.laneOffsetM-offset)<1.9;
    const lead=(offset:number)=>others.reduce<{gapM:number;speedMps:number}|null>((best,other)=>{
      const gap=(other.progressM-actor.progressM)*direction;
      return inLane(other,offset)&&gap>0&&gap<150&&(!best||gap<best.gapM)?{gapM:gap,speedMps:other.speedMps}:best;
    },null);
    const clear=(offset:number)=>others.every(other=>{
      if(!inLane(other,offset))return true;
      const gap=(other.progressM-actor.progressM)*direction;
      return gap>=0?gap>20+speed*.9+Math.max(0,speed-other.speedMps)*2.5:-gap>10+other.speedMps*.8+Math.max(0,other.speedMps-speed)*3;
    });
    const change=(next:TrafficLane,side:'left'|'right',holdS:number)=>{this.nextLaneDecisionS.set(actor.id,elapsedS+holdS);this.signalling.set(actor.id,{side,untilS:elapsedS+3.5});return next;};
    const own=lead(offsetOf(lane));
    if(left&&own&&own.gapM<25+speed*2.5&&own.speedMps<wanted-2.5&&clear(offsetOf(left))){
      const there=lead(offsetOf(left));
      if(!there||there.speedMps>own.speedMps+2)return change(left,'left',6);
    }
    if(right&&clear(offsetOf(right))){
      const there=lead(offsetOf(right));
      if(!there||there.gapM>120||there.speedMps>=wanted-1||section&&!section.open)return change(right,'right',8);
    }
    return lane;
  }
  private obstacleSnapshot(campaign:CampaignState,context:PhysicalAgentContext):RouteFollowerObstacle[]{
    const obstacles:RouteFollowerObstacle[]=[];const player=this.coordinator.physics.state,projection=this.route.project(player.position.x,player.position.z,context.playerProgressM,350),def=getVehicleDefinition(player.definitionId);
    obstacles.push({id:'player',progressM:projection.chainage,laneOffsetM:projection.lateral,direction:Math.cos(angle(player.heading-projection.sample.heading))<0?-1:1,speedMps:Math.max(0,player.speedMps),lengthM:def.lengthM,widthM:def.widthM});
    for(const actor of this.registered.values()){const d=getVehicleDefinition(actor.vehicle.definitionId);obstacles.push({id:actor.id,progressM:actor.progressM,laneOffsetM:actor.laneOffsetM,direction:actor.direction,speedMps:Math.max(0,actor.vehicle.speedMps),lengthM:d.lengthM,widthM:d.widthM});}
    for(const rival of campaign.rivals){if(rival.status==='queued')continue;const d=getVehicleDefinition(rival.carId),p=this.route.project(rival.vehicle.position.x,rival.vehicle.position.z,rival.progressM,80);obstacles.push({id:rival.id,progressM:rival.progressM,laneOffsetM:p.lateral,direction:1,speedMps:Math.max(0,rival.speedMps),lengthM:d.lengthM,widthM:d.widthM});}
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
    for(const actor of this.registered.values()) {
      const previous=this.previousProgress.get(actor.id)??actor.progressM;
      if(!this.coordinator.states.has(actor.id)) {
        const vehicle=actor.vehicle,oldHeading=vehicle.heading,oldRoad=this.route.sample(actor.progressM),oldHeight=vehicle.position.y,oldRise=this.route.levelRise(oldRoad,lateralOf(oldRoad,vehicle.position));
        const oldRotation=vehicle.rotation?{...vehicle.rotation}:roadRotation(vehicle.heading,oldRoad.grade*actor.direction);
        const unpromotedNear=distance(vehicle.position,this.coordinator.physics.state.position)<this.coordinator.options.promotionRadiusM;
        const control=routeFollowingControl(vehicle,this.route,{progressM:actor.progressM,laneOffsetM:actor.laneOffsetM,direction:actor.direction,targetSpeedMps:actor.status==='disabled'||(unpromotedNear&&!(actor.kind==='police'&&actor.status==='responding'))?0:actor.targetSpeedMps,endM:Math.min(this.route.length,context.routeMetadata.availableLengthM),headwayS:actor.headwayS,maxAccelerationMps2:actor.maxAccelerationMps2,maxThrottle:actor.maxThrottle,laneLimitsM:actor.laneLimitsM,cornerGripFraction:actor.cornerGripFraction,cornerLimitG:actor.cornerLimitG,brakeGripFraction:actor.brakeGripFraction,previewMaxM:actor.previewMaxM,grip:context.environment?.grip,obstacles:obstacles.filter(other=>other.id!==actor.id)});
        stepVehicle(vehicle,{...control.input,nitro:false},{...context.environment,gradeRad:Math.atan(oldRoad.grade*actor.direction)},dt);
        const projected=this.route.project(vehicle.position.x,vehicle.position.z,actor.progressM,Math.max(60,Math.abs(vehicle.speedMps))).chainage;
        const plausible=plausibleProgressStep(this.route,previous,Math.abs(actor.laneOffsetM)+1,vehicle.speedMps,dt);
        actor.progressM=Math.abs(projected-previous)<=plausible?projected:previous;
        const newRoad=this.route.sample(actor.progressM),gradeChange=Math.atan(newRoad.grade*actor.direction)-Math.atan(oldRoad.grade*actor.direction);
        // Far motion is constrained to the continuous source road profile. Move
        // by the actual road-height delta, retaining the exact migrated clearance
        // offset; do not snap to a stock chassis height or alter an unseen X/Z pose.
        if(actor.progressM===projected)vehicle.position.y=oldHeight+newRoad.y-oldRoad.y+(this.route.levelRise(newRoad,lateralOf(newRoad,vehicle.position))-oldRise);
        vehicle.rotation=gradeRotation(turnRotation(oldRotation,angle(vehicle.heading-oldHeading)),vehicle.heading,gradeChange);
        const q=vehicle.rotation,up={x:2*(q.x*q.y-q.w*q.z),y:1-2*(q.x*q.x+q.z*q.z),z:2*(q.y*q.z+q.w*q.x)},angular=vehicle.angularVelocity??{x:0,y:0,z:0},oldYaw=angular.x*up.x+angular.y*up.y+angular.z*up.z;
        vehicle.angularVelocity={x:angular.x+up.x*(vehicle.yawRate-oldYaw),y:angular.y+up.y*(vehicle.yawRate-oldYaw),z:angular.z+up.z*(vehicle.yawRate-oldYaw)};
      }
      const plausible=plausibleProgressStep(this.route,previous,Math.abs(actor.laneOffsetM)+1,actor.vehicle.speedMps,dt);if(Math.abs(actor.progressM-previous)>plausible)actor.progressM=previous;
      actor.lightPhaseS=(actor.lightPhaseS+dt)%1;
      if(actor.vehicle.damage.structure>actor.damageRecorded+.015&&state.elapsedS-actor.lastImpactS>.5){record(state,actor,'impact','Shared vehicle contact changed the persistent damage state.');actor.lastImpactS=state.elapsedS;actor.damageRecorded=actor.vehicle.damage.structure;}
      if(actor.kind==='civilian')this.syncTraffic(campaign,actor,dt);
    }
    this.refreshScene(state);
    this.updatePresence(campaign,context,dt);
    this.updateAircraft(campaign,state,context,dt);
    this.preparedAt=null;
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
    this.nearbyPursuers=0;this.observedRaceIncident=false;this.failingToStop=false;this.seenByPolice=false;const player=this.coordinator.physics.state,state=campaign.worldActors!;
    if(campaign.mode!=='campaign'){this.witness='none';return;}
    const aircraft=state.helicopter;if(aircraft&&aircraft.phase==='tracking'&&aircraft.lineOfSight)this.seenByPolice=true;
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
      if(look&&actor.status==='patrolling')this.watchRivals(campaign,state,actor,limit,fog);
      if(actor.status==='withdrawing'||!this.sight.get(actor.id))continue;
      police=true;
      if(responding)this.seenByPolice=true;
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
  private updateAircraft(campaign:CampaignState,state:WorldActorsState,context:PhysicalAgentContext,dt:number):void{
    const sampler=this.options.terrainHeightAt;if(!sampler){if(state.helicopter)throw new Error('Aircraft restoration requires a verified terrain sampler');this.scene.helicopter=null;return;}
    const player=this.coordinator.physics.state,requested=campaign.mode==='campaign'&&campaign.pursuit.helicopterRequested;
    if(!state.helicopter&&requested&&state.elapsedS>=state.nextAircraftS){
      state.nextAircraftS=state.elapsedS+120;
      for(const sign of [-1,1]){const progress=context.playerProgressM+sign*(this.options.spawnRadiusM+150);if(progress<10||progress>context.routeMetadata.availableLengthM-10)continue;const point=this.route.sample(progress),ground=sampler(point.x,point.z);if(ground===undefined||distance(point,player.position)<this.options.visibleRadiusM+150)continue;
        state.serial++;state.helicopter=createHelicopter(`helicopter-${state.serial}`,{x:point.x,y:Math.max(point.y,ground)+70,z:point.z});record(state,null,'aircraft','Fictional aircraft entered continuously from outside the visible area.',state.helicopter.id);break;}
    }
    const aircraft=state.helicopter;if(!aircraft){this.scene.helicopter=null;return;}
    // The crew flies to where the player was last reported once nobody can see them any more.
    const estimate=state.contact?contactEstimate(state.contact):null,lost=estimate&&!estimate.fresh?{at:this.route.sample(clamp(estimate.progressM,0,this.route.length)),speedMps:estimate.speedMps}:null;
    const believed=lost?{position:{x:lost.at.x,y:lost.at.y,z:lost.at.z},velocity:{x:Math.sin(lost.at.heading)*lost.speedMps,y:0,z:Math.cos(lost.at.heading)*lost.speedMps}}
      :{position:player.position,velocity:{x:Math.sin(player.heading)*player.speedMps,y:player.verticalSpeedMps??0,z:Math.cos(player.heading)*player.speedMps}};
    stepHelicopter(aircraft,dt,{playerPosition:player.position,targetPosition:believed.position,playerVelocity:believed.velocity,requested,terrainHeightAt:sampler,lineOfSight:(from,to)=>this.hasLineOfSight(from,{...to,y:to.y+.5})});
    if((aircraft.phase==='departing'||aircraft.phase==='disabled')&&(distance(aircraft.position,player.position)>this.options.retirementRadiusM||(aircraft.phase==='departing'&&distance(aircraft.position,aircraft.home)<30&&distance(aircraft.position,player.position)>this.options.visibleRadiusM+100))){record(state,null,'retired','Aircraft left the simulated local area with its final resource record.',aircraft.id);state.helicopter=null;state.nextAircraftS=state.elapsedS+120;}
    this.scene.helicopter=state.helicopter;
  }
  private retire(state:WorldActorsState,actor:WorldGroundActor,detail='Actor departed outside the visible area; no visible vehicle was relocated.'):void {
    const preserved=this.coordinator.unregisterActor(actor.id);if(preserved)actor.vehicle=preserved;
    record(state,actor,'retired',detail);state.retired++;
    state.ground=state.ground.filter(other=>other.id!==actor.id);this.registered.delete(actor.id);this.managedTrafficIds.delete(actor.id);this.visible.delete(actor.id);this.laneDrift.delete(actor.id);this.laneShift.delete(actor.id);this.nextLaneDecisionS.delete(actor.id);this.signalling.delete(actor.id);this.laneGoals.delete(actor.id);
  }
  synchronize(campaign:CampaignState):void {
    const state=this.attach(campaign);this.coordinator.synchronize(campaign.rivals);
    for(const actor of state.ground)if(actor.kind==='civilian')this.syncTraffic(campaign,actor);
    this.refreshScene(state);
  }
  reset():void {
    for(const actor of this.registered.values()){const state=this.coordinator.unregisterActor(actor.id);if(state)actor.vehicle=state;}
    this.registered.clear();this.previousProgress.clear();this.visible.clear();this.managedTrafficIds.clear();this.scene.helicopter=null;this.campaign=null;this.preparedAt=null;this.nearbyPursuers=0;this.observedRaceIncident=false;this.failingToStop=false;this.seenByPolice=false;this.witness='none';this.publicWitness=false;this.sight.clear();this.laneGoals.clear();this.lastLookAt=-1;
  }
  replayVehicles():ReplayVehicle[]{
    return [...this.visible.values()].map(actor=>{const v=actor.vehicle;return{id:actor.id,carId:v.definitionId,actorKind:actor.kind,model:actor.model,emergencyLights:actor.emergencyLights,lightPhaseS:actor.lightPhaseS,x:v.position.x,y:v.position.y,z:v.position.z,heading:v.heading,speedMps:v.speedMps,steer:v.steeringAngleRad,wheelAngle:v.wheels.frontLeft.angleRad,damage:v.damage.body,paint:v.cosmetics.paint,...(v.rotation?{rotation:{...v.rotation}}:{}),wheels:Object.fromEntries(Object.entries(v.wheels).map(([id,w])=>[id,{angleRad:w.angleRad,compressionM:w.compressionM,angularSpeedRad:w.angularSpeedRad}]))};});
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
  if(value.called!==undefined&&typeof value.called!=='boolean')throw new Error('Invalid police call state');
  if(value.contact!==undefined){const contact=value.contact;if(!object(contact)||!number(contact.progressM)||!number(contact.lateralM,-1e6,1e6)||!number(contact.speedMps,0,500)||!number(contact.ageS))throw new Error('Invalid police contact');}
  const ids=new Set<string>();
  for(const actor of value.ground){
    if(!object(actor)||!id(actor.id)||ids.has(actor.id)||!['civilian','police'].includes(actor.kind as string)||!Object.hasOwn(MODEL_IDS,String(actor.model)))throw new Error('Invalid persistent ground actor identity');
    ids.add(actor.id);
    if(!validateVehicleState(actor.vehicle)||actor.vehicle.definitionId!==MODEL_IDS[actor.model as WorldActorModel]||!vector(actor.vehicle.position))throw new Error('Invalid persistent ground vehicle');
    if((actor.kind==='police')!==String(actor.model).startsWith('police-')||![1,-1].includes(Number(actor.direction))||!Number.isInteger(actor.lane))throw new Error('Invalid world actor role or lane');
    if(!['cruising','patrolling','responding','withdrawing','disabled'].includes(String(actor.status))||typeof actor.active!=='boolean'||typeof actor.emergencyLights!=='boolean'||actor.transportFarPose!==false||!history(actor.history,8))throw new Error('Invalid persistent ground actor state');
    for(const key of ['progressM','bornS','targetSpeedMps','initialTargetSpeedMps','lastImpactS'])if(!number(actor[key]))throw new Error(`Invalid ground actor ${key}`);
    if(!number(actor.laneOffsetM,-120,30)||!number(actor.lightPhaseS,0,1)||!number(actor.damageRecorded,0,1))throw new Error('Invalid world actor presentation state');
    if(actor.headwayS!==undefined&&!number(actor.headwayS,.2,10))throw new Error('Invalid actor headway');
    if(actor.maxAccelerationMps2!==undefined&&!number(actor.maxAccelerationMps2,0,10))throw new Error('Invalid actor acceleration request');
    if(actor.stopM!==undefined&&!number(actor.stopM))throw new Error('Invalid actor stop marker');
    if(actor.maxThrottle!==undefined&&!number(actor.maxThrottle,0,1))throw new Error('Invalid actor throttle ceiling');
    for(const [key,low,high] of [['cornerGripFraction',0,2],['cornerLimitG',0,2],['brakeGripFraction',0,2],['previewMaxM',0,1000],['reactS',-1,30],['quarryS',0,600],['noticeS',-120,60],['yieldM',-8,8]] as const)if(actor[key]!==undefined&&!number(actor[key],low,high))throw new Error(`Invalid ground actor ${key}`);
    if(actor.quarryId!==undefined&&(!id(actor.quarryId)||actor.kind!=='police')||actor.parked!==undefined&&typeof actor.parked!=='boolean')throw new Error('Invalid police unit task');
    if(actor.laneLimitsM!==undefined&&(!Array.isArray(actor.laneLimitsM)||actor.laneLimitsM.length!==2||!actor.laneLimitsM.every(value=>number(value,-120,40))))throw new Error('Invalid actor lane limits');
  }
  if(value.helicopter!==null){
    const aircraft=value.helicopter;
    if(!object(aircraft)||!id(aircraft.id)||ids.has(aircraft.id)||!vector(aircraft.position)||!vector(aircraft.home)||!vector(aircraft.velocity,60))throw new Error('Invalid persistent aircraft pose');
    if(aircraft.lostS!==undefined&&!number(aircraft.lostS,0,1e6))throw new Error('Invalid aircraft search state');
    if(!['arriving','tracking','departing','disabled'].includes(String(aircraft.phase))||typeof aircraft.searchlight!=='boolean'||typeof aircraft.lineOfSight!=='boolean')throw new Error('Invalid persistent aircraft state');
    for(const key of ['elapsedS','nextVisibilityCheckS'])if(!number(aircraft[key]))throw new Error('Invalid aircraft clock');
    if(!number(aircraft.heading,-Math.PI,Math.PI)||!number(aircraft.bankRad,-1,1)||!number(aircraft.rotorAngleRad,0,2*Math.PI)||!number(aircraft.rotorSpeedRadS,0,50)||!number(aircraft.fuelL,0,320)||Math.hypot(aircraft.velocity.x,aircraft.velocity.z)>55.01||Math.abs(aircraft.velocity.y)>6.01)throw new Error('Invalid aircraft motion or resources');
  }
}
