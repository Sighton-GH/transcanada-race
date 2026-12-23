import { Ray } from '@dimforge/rapier3d-compat';
import type { CampaignState, RouteMetadata } from '../race/types';
import type { ReplayAircraft, ReplayVehicle } from '../race/replay';
import type { Vec3, VehicleState } from '../vehicles';
import { createVehicleState, getVehicleDefinition, stepVehicle, validateVehicleState, VEHICLE_FIXED_DT } from '../vehicles';
import type { WorldRoute } from '../world/route';
import { ROAD_SURFACE_RISE_M } from '../world/road-surface';
import { clamp, nextRandom } from '../race/random';
import { PhysicalAgentCoordinator, plausibleProgressStep, routeFollowingControl } from './physical-agents';
import type { PhysicalAgentContext, PhysicalRouteActor, RouteFollowerObstacle } from './physical-agents';
import { DEFAULT_TRAFFIC_LANES, isDividedLaneGraph, retireTrafficAgent } from './traffic';
import { carriagewayLayout, crossSection, twoWayLaneCentres, undividedSection } from '../world/carriageway';
import { oppositeAt } from '../world/medians';
import type { TrafficAgent, TrafficLane } from './traffic';
import { createHelicopter, stepHelicopter } from './helicopter';
import type { HelicopterState } from './helicopter';
import { PURSUIT_PRESETS } from './pursuit';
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
}
export interface WorldActorsState {
  schemaVersion: 1; rng: number; serial: number; elapsedS: number; nextDispatchS: number; nextAircraftS: number;
  ground: WorldGroundActor[]; helicopter: HelicopterState | null;
  retired: number; rejectedSpawns: number; history: WorldActorHistory[];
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
  private readonly nextLaneDecisionS = new Map<string, number>();
  private readonly signalling = new Map<string, { side: 'left' | 'right'; untilS: number }>();
  nearbyPursuers = 0;
  observedRaceIncident = false;
  /** A responding unit with its lights on is close to a player who is still driving on. */
  failingToStop = false;
  /** A responding unit or the helicopter's searchlight can see the player: escaping a chase needs this false for a while. */
  seenByPolice = false;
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
    const peers = this.lanes(metadata).filter(item => item.direction === lane.direction).sort((a,b) => a.id-b.id);
    if (isDividedLaneGraph(this.lanes(metadata))) {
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
  /** Lateral range of a lane target: the other carriageway's lanes, or this carriageway plus its outside paved shoulder for a responding unit. */
  private laneLimits(lane: TrafficLane | undefined, progressM: number, widthM: number, shoulder = false): [number, number] | undefined {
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
    return lane.carriageway !== 'opposite' || [0, 60, 120].every(d => this.route.hasOppositeCarriageway(clamp(progressM + d * lane.direction, 0, this.route.length)));
  }
  private createGround(state: WorldActorsState, model: WorldActorModel, id: string, lane: TrafficLane, progressM: number, metadata: RouteMetadata, speedMps: number, traffic?: TrafficAgent): WorldGroundActor | null {
    const def = getVehicleDefinition(MODEL_IDS[model]), sample = this.route.sample(progressM), offset = this.laneOffset(lane,metadata,progressM);
    const fits = lane.carriageway === 'opposite' ? this.laneAvailable(lane, progressM) : Math.abs(offset) + def.widthM * .5 + .1 <= sample.width * .5;
    if (!fits || progressM < def.lengthM || progressM > this.route.length - def.lengthM || state.ground.length >= MAX_GROUND) return null;
    const vehicle = createVehicleState(def, { x: sample.x + Math.cos(sample.heading) * offset, y: sample.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: sample.z - Math.sin(sample.heading) * offset });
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
      ...(lane.carriageway==='opposite'?{laneLimitsM:this.laneLimits(lane,progressM,def.widthM)}:{}) };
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
  private spawnPolice(campaign:CampaignState,state:WorldActorsState,context:PhysicalAgentContext):void {
    if(campaign.mode!=='campaign'||state.elapsedS<state.nextDispatchS)return;
    const police=state.ground.filter(actor=>actor.kind==='police'&&actor.status!=='disabled'&&actor.status!=='withdrawing');
    const requested=Math.min(PURSUIT_PRESETS[campaign.pursuit.difficulty].maximumUnits,Math.max(1,campaign.pursuit.requestedGroundUnits));
    if(police.length>=requested)return;
    const responding=campaign.pursuit.requestedGroundUnits>0;
    state.nextDispatchS=state.elapsedS+(responding?8:90);
    const model:WorldActorModel=random(state)<.45?'police-electric':'police-sedan';
    // On a divided highway every unit uses this carriageway. Ambient patrols, and responses to a
    // player faster than a patrol car, enter ahead and are caught up with; others close from behind.
    const lanes=this.lanes(context.routeMetadata),divided=isDividedLaneGraph(lanes),top=getVehicleDefinition(MODEL_IDS[model]).stockTopSpeedMps;
    const behind=police.filter(actor=>(context.playerProgressM-actor.progressM)*actor.direction>0).length;
    const aheadFirst=divided&&(!responding||Math.abs(this.coordinator.physics.state.speedMps)>top*.8||behind>0);
    const offsets=(aheadFirst?[1,-1,1,-1]:[-1,1,-1,1]).map((sign,index)=>sign*(this.options.spawnRadiusM+index*85));
    for(const offset of offsets){
      const progress=context.playerProgressM+offset;if(progress<20||progress>Math.min(this.route.length,context.routeMetadata.availableLengthM)-20)continue;
      const lane=divided?lanes.filter(item=>item.direction===1).sort((a,b)=>a.id-b.id)[0]:lanes.find(item=>item.direction===(offset<0?1:-1));if(!lane)continue;
      const point=this.route.sample(progress);if(distance(point,this.coordinator.physics.state.position)<this.options.visibleRadiusM+100)continue;
      const actor=this.createGround(state,model,`police-${state.serial+1}`,lane,progress,context.routeMetadata,lane.speedLimitMps);
      if(actor){state.serial++;actor.status=campaign.pursuit.requestedGroundUnits>0?'responding':'patrolling';actor.emergencyLights=actor.status==='responding';return;}
    }
    state.rejectedSpawns++;record(state,null,'spawn-blocked','No unobstructed out-of-view source road position was available.','police-dispatch');
  }
  beforePhysics(campaign:CampaignState,context:PhysicalAgentContext):void {
    if(this.preparedAt!==null)throw new Error('World actors already prepared');
    const state=this.attach(campaign);state.elapsedS=campaign.elapsedS;
    const trafficIds=new Set(campaign.traffic.agents.map(item=>item.id)),divided=isDividedLaneGraph(this.lanes(context.routeMetadata));
    const body=this.coordinator.physics.state,projection=this.route.project(body.position.x,body.position.z,context.playerProgressM,350);
    const player={progressM:projection.chainage,lateralM:projection.lateral,speedMps:body.speedMps};
    // A unit ahead only blocks the player's lane when another unit is already on the player's tail.
    const boxing=state.ground.some(actor=>actor.kind==='police'&&actor.status==='responding'&&actor.direction>0&&player.progressM-actor.progressM>0&&player.progressM-actor.progressM<150);
    // Other road users as the route followers see them, for civilians deciding whether a lane is clear.
    const snapshot=divided?this.obstacleSnapshot(campaign,context):[];
    for(const actor of [...state.ground]) {
      const separation=distance(actor.vehicle.position,this.coordinator.physics.state.position);
      const noSource=actor.kind==='civilian'&&!trafficIds.has(actor.id);
      if((noSource||actor.kind==='police'||actor.status==='withdrawing'||actor.status==='disabled')&&separation>this.options.retirementRadiusM){this.retire(state,actor);continue;}
      if(actor.vehicle.destroyed||(actor.vehicle.fuelL<=0&&actor.vehicle.batteryKwh<=0&&Math.abs(actor.vehicle.speedMps)<.3)){
        if(actor.status!=='disabled')record(state,actor,'disabled','Vehicle remains in place after damage or depleted energy.');actor.status='disabled';actor.targetSpeedMps=0;actor.emergencyLights=false;
      } else if(actor.kind==='police'){
        const old=actor.status;
        // An oncoming unit on an undivided road that has passed the player turns away; a unit on the
        // player's own carriageway keeps pursuing whether it is ahead or behind.
        if(campaign.mode!=='campaign'||(actor.status==='responding'&&campaign.pursuit.requestedGroundUnits===0)||(actor.status==='responding'&&actor.direction<0&&(actor.progressM-context.playerProgressM)*actor.direction>80))actor.status='withdrawing';
        else if(campaign.pursuit.requestedGroundUnits>0&&actor.status==='patrolling')actor.status='responding';
        if(old!==actor.status&&actor.status==='withdrawing')record(state,actor,'withdrawing','Fictional response ended; the existing vehicle continues away.');
        actor.emergencyLights=actor.status==='responding';
        if(actor.status==='responding'&&actor.direction>0)this.pursue(actor,context,player,boxing);
        else { actor.targetSpeedMps=actor.initialTargetSpeedMps;actor.headwayS=1.25;actor.maxAccelerationMps2=2.5;actor.maxThrottle=.75;delete actor.laneLimitsM; }
        if(campaign.pursuit.stage==='caught')actor.targetSpeedMps=0;
      }
      let lane=this.lanes(context.routeMetadata).find(item=>item.id===actor.lane);
      if(!lane||lane.direction!==actor.direction){actor.targetSpeedMps=0;if(actor.status!=='disabled')record(state,actor,'disabled','Source lane no longer available; vehicle stopped without relocation.');actor.status='disabled';continue;}
      if((divided||this.route.twoWayAt(actor.progressM))&&actor.kind==='civilian'){
        // Keep to the same lane through tapers, where the carriageway width (and the other carriageway's position) changes.
        const def=getVehicleDefinition(actor.vehicle.definitionId),ahead=clamp(actor.progressM+actor.direction*25,0,this.route.length);
        // Realistic lane use on a divided highway: pass a slower vehicle on the left when the lane is clear, move back
        // right once it can, signalling first, and drift across over about three seconds rather than jumping.
        if(divided&&lane.carriageway!=='opposite'&&actor.status==='cruising'){
          const next=this.laneChoice(actor,lane,context.routeMetadata,snapshot,state.elapsedS);
          if(next!==lane){actor.lane=next.id;lane=next;}
        }
        const goal=this.laneOffset(lane,context.routeMetadata,ahead),last=this.laneDrift.get(actor.id),step=TRAFFIC_LANE_CHANGE_MPS*VEHICLE_FIXED_DT;
        actor.laneOffsetM=last===undefined||actor.kind!=='civilian'?goal:last+clamp(goal-last,-step,step);
        this.laneDrift.set(actor.id,actor.laneOffsetM);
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
  /** Fictional pursuit driving for a responding unit on the player's carriageway. It only chooses a
   * lane and a speed request; the shared tyre model, its own power and grip decide what it achieves.
   * No catch-up multiplier: a faster player pulls away, and units dispatched ahead are caught up with. */
  private pursue(actor:WorldGroundActor,context:PhysicalAgentContext,player:{progressM:number;lateralM:number;speedMps:number},boxing:boolean):void{
    const def=getVehicleDefinition(actor.vehicle.definitionId),top=def.stockTopSpeedMps,gap=(player.progressM-actor.progressM)*actor.direction;
    const width=this.route.sample(actor.progressM).width,centres=this.route.twoWayAt(actor.progressM)?twoWayLaneCentres(width).ours:carriagewayLayout(width).laneCentresM,layout={lanes:centres.length,laneCentresM:centres},speed=Math.max(0,player.speedMps);
    actor.maxThrottle=1;actor.maxAccelerationMps2=6;actor.laneLimitsM=this.laneLimits(undefined,actor.progressM,def.widthM,true);
    if(gap>0){
      // Behind the player: close at full pace, then hold a short following distance in the player's lane.
      // About 0.8 s behind at speed: close enough to stay on the player, far enough to stop when they brake hard.
      const bumpers=(def.lengthM+getVehicleDefinition(this.coordinator.physics.state.definitionId).lengthM)/2,follow=4+bumpers+speed*.8;
      actor.targetSpeedMps=gap>140+follow?top:clamp(speed+(gap-follow)*.35,0,top);
      // Never faster than it could stop from (planning on 5 m/s²) in the gap plus the distance the
      // player needs to stop under hard braking (8 m/s²): a sudden stop in front does not end in a crash.
      actor.targetSpeedMps=Math.min(actor.targetSpeedMps,Math.sqrt(Math.max(0,2*5*(gap-bumpers-3)+speed*speed*5/8)));
      // Alongside the player it holds its lane rather than steering into the player's door.
      if(gap>15)actor.laneOffsetM=gap<260?player.lateralM:layout.laneCentresM[layout.lanes-1]!;actor.headwayS=.8;
    } else if(boxing){
      // Ahead of the player with another unit on the player's tail: ease off so the player comes up behind,
      // take the player's lane once close and keep slowing down to a stop in front of them (a rolling block).
      // A player who changes lanes and passes gets away from this unit.
      actor.targetSpeedMps=clamp(-gap>150?speed*.6:speed-3,-gap<60?0:9,top);
      if(-gap>15)actor.laneOffsetM=-gap<220?player.lateralM:layout.laneCentresM[0]!;actor.headwayS=1.25;
    } else {
      // Alone ahead of the player: hold the slow lane at patrol pace and let them come past, then give chase.
      actor.targetSpeedMps=Math.min(top,actor.initialTargetSpeedMps);actor.laneOffsetM=layout.laneCentresM[0]!;actor.headwayS=1.25;
    }
    void context;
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
    const peers=this.lanes(metadata).filter(item=>item.direction===lane.direction&&item.carriageway===lane.carriageway).sort((a,b)=>a.id-b.id);
    const index=peers.findIndex(item=>item.id===lane.id),left=peers[index+1],right=peers[index-1];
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
      if(!there||there.gapM>120||there.speedMps>=wanted-1)return change(right,'right',8);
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
    const obstacles=this.obstacleSnapshot(campaign,context);
    for(const actor of this.registered.values()) {
      const previous=this.previousProgress.get(actor.id)??actor.progressM;
      if(!this.coordinator.states.has(actor.id)) {
        const vehicle=actor.vehicle,oldHeading=vehicle.heading,oldRoad=this.route.sample(actor.progressM),oldHeight=vehicle.position.y;
        const oldRotation=vehicle.rotation?{...vehicle.rotation}:roadRotation(vehicle.heading,oldRoad.grade*actor.direction);
        const unpromotedNear=distance(vehicle.position,this.coordinator.physics.state.position)<this.coordinator.options.promotionRadiusM;
        const control=routeFollowingControl(vehicle,this.route,{progressM:actor.progressM,laneOffsetM:actor.laneOffsetM,direction:actor.direction,targetSpeedMps:actor.status==='disabled'||unpromotedNear?0:actor.targetSpeedMps,endM:Math.min(this.route.length,context.routeMetadata.availableLengthM),headwayS:actor.headwayS,maxAccelerationMps2:actor.maxAccelerationMps2,maxThrottle:actor.maxThrottle,laneLimitsM:actor.laneLimitsM,grip:context.environment?.grip,obstacles:obstacles.filter(other=>other.id!==actor.id)});
        stepVehicle(vehicle,{...control.input,nitro:false},{...context.environment,gradeRad:Math.atan(oldRoad.grade*actor.direction)},dt);
        const projected=this.route.project(vehicle.position.x,vehicle.position.z,actor.progressM,Math.max(60,Math.abs(vehicle.speedMps))).chainage;
        const plausible=plausibleProgressStep(this.route,previous,Math.abs(actor.laneOffsetM)+1,vehicle.speedMps,dt);
        actor.progressM=Math.abs(projected-previous)<=plausible?projected:previous;
        const newRoad=this.route.sample(actor.progressM),gradeChange=Math.atan(newRoad.grade*actor.direction)-Math.atan(oldRoad.grade*actor.direction);
        // Far motion is constrained to the continuous source road profile. Move
        // by the actual road-height delta, retaining the exact migrated clearance
        // offset; do not snap to a stock chassis height or alter an unseen X/Z pose.
        if(actor.progressM===projected)vehicle.position.y=oldHeight+newRoad.y-oldRoad.y;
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
    this.updatePresence(campaign,context);
    this.updateAircraft(campaign,state,context,dt);
    this.preparedAt=null;
  }
  private refreshScene(state:WorldActorsState):void {
    this.visible.clear();for(const actor of state.ground)if(this.coordinator.states.has(actor.id))this.visible.set(actor.id,actor);
    this.scene.helicopter=state.helicopter;
  }
  private hasLineOfSight(from:Vec3,to:Vec3,excludeId?:string):boolean{
    const physics=this.coordinator.physics,delta={x:to.x-from.x,y:to.y-from.y,z:to.z-from.z},length=Math.hypot(delta.x,delta.y,delta.z);if(length<.001)return true;
    const origin={x:from.x-physics.origin.x,y:from.y-physics.origin.y,z:from.z-physics.origin.z};
    const ray=new Ray(origin,{x:delta.x/length,y:delta.y/length,z:delta.z/length});
    const hit=physics.world.castRay(ray,length,true,undefined,undefined,undefined,excludeId?this.coordinator.getPhysicalActor(excludeId)?.body:undefined);
    return !hit||hit.collider.parent()?.handle===physics.body.handle;
  }
  private updatePresence(campaign:CampaignState,context:PhysicalAgentContext):void{
    this.nearbyPursuers=0;this.observedRaceIncident=false;this.failingToStop=false;this.seenByPolice=false;const player=this.coordinator.physics.state;
    if(campaign.mode!=='campaign')return;
    if(campaign.worldActors?.helicopter?.searchlight)this.seenByPolice=true;
    const playerDef=getVehicleDefinition(player.definitionId),target={...player.position,y:player.position.y+.3};
    for(const actor of this.visible.values()){
      if(actor.kind!=='police'||actor.status==='disabled'||actor.status==='withdrawing')continue;
      const separation=distance(actor.vehicle.position,player.position);if(separation>180||Math.abs(actor.vehicle.position.y-player.position.y)>5)continue;
      const visible=this.hasLineOfSight({...actor.vehicle.position,y:actor.vehicle.position.y+.35},target,actor.id);if(!visible)continue;
      if(actor.status==='responding')this.seenByPolice=true;
      if(Math.abs(player.speedMps)>(context.routeMetadata.roadSpeedMps??27.8)*1.55)this.observedRaceIncident=true;
      // Driving on with a responding unit's lights close behind or beside is failing to stop: the
      // response keeps building instead of cooling off while the unit is on the player's bumper.
      if(actor.status==='responding'&&separation<150&&Math.abs(player.speedMps)>10)this.failingToStop=true;
      // A unit counts when it has actually reached the player and is itself nearly stopped; the
      // campaign decides from the player's own speed whether that is a sustained stop.
      const def=getVehicleDefinition(actor.vehicle.definitionId),captureDistance=(def.lengthM+playerDef.lengthM)*.5+7;
      if(actor.status==='responding'&&separation<captureDistance&&Math.abs(actor.vehicle.speedMps)<4&&Math.abs(player.speedMps)<6&&Math.abs(actor.vehicle.position.y-player.position.y)<2.5)this.nearbyPursuers++;
    }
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
    stepHelicopter(aircraft,dt,{playerPosition:player.position,playerVelocity:{x:Math.sin(player.heading)*player.speedMps,y:player.verticalSpeedMps??0,z:Math.cos(player.heading)*player.speedMps},requested,terrainHeightAt:sampler,lineOfSight:(from,to)=>this.hasLineOfSight(from,{...to,y:to.y+.5})});
    if((aircraft.phase==='departing'||aircraft.phase==='disabled')&&(distance(aircraft.position,player.position)>this.options.retirementRadiusM||(aircraft.phase==='departing'&&distance(aircraft.position,aircraft.home)<30&&distance(aircraft.position,player.position)>this.options.visibleRadiusM+100))){record(state,null,'retired','Aircraft left the simulated local area with its final resource record.',aircraft.id);state.helicopter=null;state.nextAircraftS=state.elapsedS+120;}
    this.scene.helicopter=state.helicopter;
  }
  private retire(state:WorldActorsState,actor:WorldGroundActor,detail='Actor departed outside the visible area; no visible vehicle was relocated.'):void {
    const preserved=this.coordinator.unregisterActor(actor.id);if(preserved)actor.vehicle=preserved;
    record(state,actor,'retired',detail);state.retired++;
    state.ground=state.ground.filter(other=>other.id!==actor.id);this.registered.delete(actor.id);this.managedTrafficIds.delete(actor.id);this.visible.delete(actor.id);this.laneDrift.delete(actor.id);this.nextLaneDecisionS.delete(actor.id);this.signalling.delete(actor.id);
  }
  synchronize(campaign:CampaignState):void {
    const state=this.attach(campaign);this.coordinator.synchronize(campaign.rivals);
    for(const actor of state.ground)if(actor.kind==='civilian')this.syncTraffic(campaign,actor);
    this.refreshScene(state);
  }
  reset():void {
    for(const actor of this.registered.values()){const state=this.coordinator.unregisterActor(actor.id);if(state)actor.vehicle=state;}
    this.registered.clear();this.previousProgress.clear();this.visible.clear();this.managedTrafficIds.clear();this.scene.helicopter=null;this.campaign=null;this.preparedAt=null;this.nearbyPursuers=0;this.observedRaceIncident=false;this.failingToStop=false;this.seenByPolice=false;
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
  const ids=new Set<string>();
  for(const actor of value.ground){
    if(!object(actor)||!id(actor.id)||ids.has(actor.id)||!['civilian','police'].includes(actor.kind as string)||!Object.hasOwn(MODEL_IDS,String(actor.model)))throw new Error('Invalid persistent ground actor identity');
    ids.add(actor.id);
    if(!validateVehicleState(actor.vehicle)||actor.vehicle.definitionId!==MODEL_IDS[actor.model as WorldActorModel]||!vector(actor.vehicle.position))throw new Error('Invalid persistent ground vehicle');
    if((actor.kind==='police')!==String(actor.model).startsWith('police-')||![1,-1].includes(Number(actor.direction))||!Number.isInteger(actor.lane))throw new Error('Invalid world actor role or lane');
    if(!['cruising','patrolling','responding','withdrawing','disabled'].includes(String(actor.status))||typeof actor.active!=='boolean'||typeof actor.emergencyLights!=='boolean'||actor.transportFarPose!==false||!history(actor.history,8))throw new Error('Invalid persistent ground actor state');
    for(const key of ['progressM','bornS','targetSpeedMps','initialTargetSpeedMps','lastImpactS'])if(!number(actor[key]))throw new Error(`Invalid ground actor ${key}`);
    if(!number(actor.laneOffsetM,-30,30)||!number(actor.lightPhaseS,0,1)||!number(actor.damageRecorded,0,1))throw new Error('Invalid world actor presentation state');
    if(actor.headwayS!==undefined&&!number(actor.headwayS,.2,10))throw new Error('Invalid actor headway');
    if(actor.maxAccelerationMps2!==undefined&&!number(actor.maxAccelerationMps2,0,10))throw new Error('Invalid actor acceleration request');
    if(actor.stopM!==undefined&&!number(actor.stopM))throw new Error('Invalid actor stop marker');
    if(actor.maxThrottle!==undefined&&!number(actor.maxThrottle,0,1))throw new Error('Invalid actor throttle ceiling');
    if(actor.laneLimitsM!==undefined&&(!Array.isArray(actor.laneLimitsM)||actor.laneLimitsM.length!==2||!actor.laneLimitsM.every(value=>number(value,-40,40))))throw new Error('Invalid actor lane limits');
  }
  if(value.helicopter!==null){
    const aircraft=value.helicopter;
    if(!object(aircraft)||!id(aircraft.id)||ids.has(aircraft.id)||!vector(aircraft.position)||!vector(aircraft.home)||!vector(aircraft.velocity,60))throw new Error('Invalid persistent aircraft pose');
    if(!['arriving','tracking','departing','disabled'].includes(String(aircraft.phase))||typeof aircraft.searchlight!=='boolean'||typeof aircraft.lineOfSight!=='boolean')throw new Error('Invalid persistent aircraft state');
    for(const key of ['elapsedS','nextVisibilityCheckS'])if(!number(aircraft[key]))throw new Error('Invalid aircraft clock');
    if(!number(aircraft.heading,-Math.PI,Math.PI)||!number(aircraft.bankRad,-1,1)||!number(aircraft.rotorAngleRad,0,2*Math.PI)||!number(aircraft.rotorSpeedRadS,0,50)||!number(aircraft.fuelL,0,320)||Math.hypot(aircraft.velocity.x,aircraft.velocity.z)>55.01||Math.abs(aircraft.velocity.y)>6.01)throw new Error('Invalid aircraft motion or resources');
  }
}
