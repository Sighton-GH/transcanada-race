import {assertTankHillSaveStageCoverage,assertTankHillReplayStageCoverage,selectTankHillSaveStage,selectTankHillReplayStage,prepareTankHillSaveStage,prepareTankHillReplayStage,migrateTankHillDetachedSaveStage,migrateTankHillReplayStage,ownTankHillSupportMarker,type TankHillSaveSelection} from './tank-hill-pose-migration';
import {ownTankHillSourceState} from './tank-hill-historical-sources';
import {migrateIr17SavedPose,migrateIr17RecordedPoses,preflightHistoricalIr17Save,preflightHistoricalIr17Replay} from './ir17-pose-migration';
import {migratePortLanesPose} from './port-lanes-migration';
import {migratePortNorthCollectorPose} from './port-collector-north-migration';
import {migratePortCollectorPose} from './port-collector-migration';
import {migratePacificRampPose} from './pacific-ramp-migration';
import {migratePortMannPose} from './port-mann-migration';
import {railOverpassAffected} from './rail-overpass-grade';
import {LAKE_LOUISE_ROUTE_ID,LAKE_LOUISE_MIGRATION_M} from './generated/lake-louise-v9-westbound';
import { carriagewayLayout, oppositeCarriageway } from './carriageway';
import { levelAcross } from './race-vertical';
import { mirroredMedianGap } from './medians';
import { westboundAt, westboundProfile } from './westbound';
import type { WorldGroundActor } from '../ai/world-actors';
import { alignments } from './generated/alignments';
import { ROAD_GEOMETRY_VERSION, SaveError, type GameSnapshot } from '../storage/save';
import type { VehicleState } from '../vehicles/types';
import {validateReplayData,type ReplayData} from '../race/replay';
import type { Vec3, Quaternion, LocalFrame } from './geodesy';
import { easeLine, easeCorridor, prepareHopeCorridor, WorldRoute,type PreviousAlignment } from './route';
import { HOPE_ROUTE_ID } from './highway-lanes';
import { NORTH_VAN_MIGRATION_M } from './generated/north-van-v2-westbound';
import {ROGERS_MIGRATION_M,ROGERS_ROUTE_ID} from './generated/rogers-v3-westbound';
import {YOHO_MIGRATION_M,YOHO_ROUTE_ID} from './generated/yoho-v4-westbound';
import {GOLDEN_NORTH_MIGRATION_M,GOLDEN_NORTH_ROUTE_ID} from './generated/golden-north-v8-westbound';
import {GOLDEN_WEST_MIGRATION_M,GOLDEN_WEST_ROUTE_ID} from './generated/golden-west-v7-westbound';
import {SAVONA_MIGRATION_M,SAVONA_ROUTE_ID} from './generated/savona-v6-westbound';
import {WEST_PASS_MIGRATION_M,WEST_PASS_ROUTE_ID} from './generated/west-pass-v5-westbound';

const previous = new WeakMap<WorldRoute, WeakMap<LocalFrame, WorldRoute>>();

/** The road as it lay before the line was moved onto the map. Only built when an unversioned pose is read. */
export function oldRoad(route: WorldRoute, source: WorldRoute) {
  let frames=previous.get(source);
  if(!frames)previous.set(source,frames=new WeakMap());
  let old = frames.get(route.frame);
  if (!old) {
    const data = { ...source.data, points: source.data.points.map(p => ({ ...p })),
      ...(source.data.startApproach && { startApproach: source.data.startApproach.map(p=>({...p})) }) };
    if (data.id === HOPE_ROUTE_ID) prepareHopeCorridor(data, false);
    old = new WorldRoute({ ...data, points: easeLine(data).points, eased: true, origin: route.frame.origin });
    frames.set(route.frame, old);
  }
  return old;
}

const previousAligned=new Map<PreviousAlignment,WeakMap<WorldRoute,WeakMap<LocalFrame,WorldRoute>>>();
/** Rebuild a previous corrected/eased road, omitting only its new local patch. */
function oldAlignedRoad(route:WorldRoute,source:WorldRoute,kind:PreviousAlignment){
 let cache=previousAligned.get(kind);if(!cache)previousAligned.set(kind,cache=new WeakMap());
 let frames=cache.get(source);if(!frames)cache.set(source,frames=new WeakMap());
 let old=frames.get(route.frame);
 if(!old){
  const data={...source.data,points:source.data.points.map(p=>({...p}))};
  easeCorridor(data,kind);
  old=new WorldRoute({...data,origin:route.frame.origin});frames.set(route.frame,old);
 }
 return old;
}
export const oldRogersRoad=(route:WorldRoute,source:WorldRoute)=>oldAlignedRoad(route,source,'rogers-v3');
export const oldYohoRoad=(route:WorldRoute,source:WorldRoute)=>oldAlignedRoad(route,source,'yoho-v4');
export const oldWestPassRoad=(route:WorldRoute,source:WorldRoute)=>oldAlignedRoad(route,source,'west-pass-v5');
export const oldSavonaRoad=(route:WorldRoute,source:WorldRoute)=>oldAlignedRoad(route,source,'savona-v6');
export const oldGoldenWestRoad=(route:WorldRoute,source:WorldRoute)=>oldAlignedRoad(route,source,'golden-west-v7');
export const oldGoldenNorthRoad=(route:WorldRoute,source:WorldRoute)=>oldAlignedRoad(route,source,'golden-north-v8');
export const oldLakeLouiseRoad=(route:WorldRoute,source:WorldRoute)=>oldAlignedRoad(route,source,'lake-louise-v9');
export const oldLakeRailRoad=(route:WorldRoute,source:WorldRoute)=>oldAlignedRoad(route,source,'lake-rail-v10');

function move(
  route: WorldRoute,
  progress: number,
  position: Vec3,
  pose: { heading: number; rotation?: Quaternion; angularVelocity?: Vec3; velocity?: Vec3; trailerPoses?: number[]; service?: VehicleState['service']; presentation?: { service: VehicleState['service'] } },
  player: boolean,
  version?: number,
  traffic?: WorldGroundActor | 'replay',
) {
  // IR17 needs original file provenance, so its v16 stage runs after the
  // previous per-pose versions, below, rather than using the v15 road line.
  if(version===16||version===17)return;
  if(version===15){migratePortLanesPose(route,progress,position,pose,traffic==='replay'?undefined:traffic,player||traffic&&traffic!=='replay'?85:1500);return;}
  if(version===14){migratePortNorthCollectorPose(route,progress,position,pose,player||traffic&&traffic!=='replay'?85:1500);return;}
  if(version===13){migratePortCollectorPose(route,progress,position,pose,traffic==='replay'?undefined:traffic,player||traffic&&traffic!=='replay'?85:1500);return;}
  if(version===12){migratePacificRampPose(route,progress,position,pose,player||traffic&&traffic!=='replay'?85:1500);return;}
  if(version===11){migratePortMannPose(route,progress,position,pose,traffic==='replay'?undefined:traffic,player||traffic&&traffic!=='replay'?85:1500);return;}
  const section = route.sectionAt(progress);
  const spans = alignments[section.route.id] ?? [];
  const canyon = !version && section.route.id === 'hwy1-golden-banff-dev-v1';
  // Migrate each later local correction in order for modern saves.
  // Older versions use the original road and move directly onto the current line.
  const incremental=version===2||version===3||version===4||version===5||version===6||version===7||version===8||version===9||version===10;
  const changed = (s: number, tolerance: number) => version===10?railOverpassAffected(section.route.id,s,tolerance):version===9?section.route.id===LAKE_LOUISE_ROUTE_ID&&LAKE_LOUISE_MIGRATION_M.some(([a,b])=>s>=a-tolerance&&s<=b+tolerance):version===8?section.route.id===GOLDEN_NORTH_ROUTE_ID&&s>=GOLDEN_NORTH_MIGRATION_M[0]-tolerance&&s<=GOLDEN_NORTH_MIGRATION_M[1]+tolerance:version===7?section.route.id===GOLDEN_WEST_ROUTE_ID&&s>=GOLDEN_WEST_MIGRATION_M[0]-tolerance&&s<=GOLDEN_WEST_MIGRATION_M[1]+tolerance:version===6?section.route.id===SAVONA_ROUTE_ID&&s>=SAVONA_MIGRATION_M[0]-tolerance&&s<=SAVONA_MIGRATION_M[1]+tolerance:version===5?section.route.id===WEST_PASS_ROUTE_ID&&s>=WEST_PASS_MIGRATION_M[0]-tolerance&&s<=WEST_PASS_MIGRATION_M[1]+tolerance:version===4?section.route.id===YOHO_ROUTE_ID&&s>=YOHO_MIGRATION_M[0]-tolerance&&s<=YOHO_MIGRATION_M[1]+tolerance:version===3 ? section.route.id===ROGERS_ROUTE_ID&&s>=ROGERS_MIGRATION_M[0]-tolerance&&s<=ROGERS_MIGRATION_M[1]+tolerance : version===2 ? section.route.id===HOPE_ROUTE_ID&&s>=NORTH_VAN_MIGRATION_M[0]-tolerance&&s<=NORTH_VAN_MIGRATION_M[1]+tolerance : (canyon && s >= 240 - tolerance && s <= 16448 + tolerance) ||
    spans.some(span => s >= span.from - tolerance && s <= span.to + tolerance);
  const local = progress - section.offsetM;
  const nearWest = (player || traffic) && (!incremental||changed(local,1500)) && [-1500, 0, 1500].some(d => westboundProfile(route.id, progress + d));
  if (!nearWest && !changed(local, player ? 0 : 1500)) return;
  const old = version===10?oldLakeRailRoad(route,section.route.source):version===9?oldLakeLouiseRoad(route,section.route.source):version===8?oldGoldenNorthRoad(route,section.route.source):version===7?oldGoldenWestRoad(route,section.route.source):version===6?oldSavonaRoad(route,section.route.source):version===5?oldWestPassRoad(route,section.route.source):version===4?oldYohoRoad(route,section.route.source):version===3?oldRogersRoad(route,section.route.source):oldRoad(route, section.route.source);
  const projected = old.project(position.x, position.z, local, player ? 100 : 1500);
  const s = player || (incremental&&traffic&&traffic!=='replay') ? local : projected.chainage;
  if(incremental&&!changed(s,0))return;
  if(player&&Math.abs(projected.chainage-s)>3)return;
  // v9→v10 changes horizontal placement, v10→v11 raises the same
  // crossing. Use the actual intermediate v10 geometry, so that the later
  // elevation correction is not applied twice to an older pose.
  const intermediate=version===9?oldLakeRailRoad(route,section.route.source):undefined;
  const target=intermediate??route, targetS=intermediate?s:section.offsetM+s;
  const a=old.sample(s),west=nearWest&&westboundAt(target,targetS);
  const oldWest=incremental&&nearWest?westboundAt(old,s,version===10?false:version===9?'lake-louise-v9':version===8?'golden-north-v8':version===7?'golden-west-v7':version===6?'savona-v6':version===5?'west-pass-v5':version===4?'yoho-v4':version===3?'rogers-v3':true):undefined;
  let b = target.sample(targetS);
  const before = oppositeCarriageway(a.width, mirroredMedianGap(section.route.id, s));
  // Saved traffic has a direction; the player can drive either way (especially in Freeplay).
  // For the player and replay poses, identify the original carriageway from position, not heading.
  // Preserve lean and distance off lane, even for a player driving against its traffic.
  const onWest = player || traffic === 'replay'
    ? projected.lateral < (oldWest?.pavedInnerM ?? before.pavedInnerM)
    : traffic !== undefined && traffic.direction < 0;
  if (west && onWest) {
    const after = oppositeCarriageway(west.width);
    const oldSlow=carriagewayLayout(oldWest?.width??a.width).laneCentresM[0]!;
    const lane = (oldWest?.centreM??before.centreM) - oldSlow;
    const slow = carriagewayLayout(west.width).laneCentresM[0]!;
    if(oldWest){
      a.x=oldWest.x-Math.cos(oldWest.heading)*oldSlow;a.z=oldWest.z+Math.sin(oldWest.heading)*oldSlow;a.y=oldWest.y-.02*oldSlow;a.heading=oldWest.heading;
    }else{
      a.x += Math.cos(a.heading) * lane;
      a.z -= Math.sin(a.heading) * lane;
      a.y += lane * levelAcross(old, s, a.heading) - .02 * (before.pavedInnerM - lane);
    }
    b = { ...b, heading: west.heading, x: west.x - Math.cos(west.heading) * slow,
      z: west.z + Math.sin(west.heading) * slow, y: west.y - .02 * slow };
    if (traffic && traffic !== 'replay') {
      traffic.laneOffsetM += (incremental?west.centreM:after.centreM) - slow - lane;
      delete traffic.laneLimitsM; // The driver recalculates limits at the next look.
    }
  } else if (!changed(s, 0)) return;
  const turn = b.heading - a.heading,
    c = Math.cos(turn),
    d = Math.sin(turn);
  const x = position.x - a.x,
    z = position.z - a.z;
  position.x = b.x + x * c + z * d;
  position.z = b.z + z * c - x * d;
  position.y += b.y - a.y;
  pose.heading += turn;
  // Spin is stored in the world frame, unlike the car's local yaw rate.
  const velocity = pose.velocity;
  if (velocity) pose.velocity = { x: velocity.x * c + velocity.z * d, y: velocity.y, z: velocity.z * c - velocity.x * d };
  const spin = pose.angularVelocity;
  if (spin) pose.angularVelocity = { x: spin.x * c + spin.z * d, y: spin.y, z: spin.z * c - spin.x * d };
  // Trailer centres, joint angles and rotations are tractor-relative.
  // Their velocity and angular velocity triples, however, are world-space.
  const trailers = pose.trailerPoses;
  if (trailers) for (let k = 0; k + 16 < trailers.length; k += 17) {
    for (const i of [k + 7, k + 10]) {
      const x = trailers[i]!, z = trailers[i + 2]!;
      trailers[i] = x * c + z * d;
      trailers[i + 2] = z * c - x * d;
    }
  }
  const u = Math.cos(turn / 2), v = Math.sin(turn / 2);
  const rotate = (q: Quaternion): Quaternion => ({ x: u * q.x + v * q.z, y: u * q.y + v * q.w, z: u * q.z - v * q.x, w: u * q.w - v * q.y });
  if (pose.rotation) pose.rotation = rotate(pose.rotation);
  // The mobile support truck has an absolute drawn pose, but its gap and
  // connection are relative to this car. Move both through the same correction.
  const truck = (pose.service ?? pose.presentation?.service)?.truck;
  if (truck) {
    const tx = truck.x - a.x, tz = truck.z - a.z;
    truck.x = b.x + tx * c + tz * d;
    truck.z = b.z + tz * c - tx * d;
    truck.y += b.y - a.y;
    truck.heading += turn;
    if (truck.rotation) truck.rotation = rotate(truck.rotation);
  }
}

function migrationVersions(version:number|undefined):(number|undefined)[]{
 if(version!==undefined&&version>=2&&version<ROAD_GEOMETRY_VERSION)return Array.from({length:ROAD_GEOMETRY_VERSION-version},(_,i)=>version+i);
 return [version];
}
/** Read ORIGINAL version/hash/revision/marker before route hash adoption or
 * any prior-stage mutation. The returned per-item plan is frozen. */
export async function prepareCanyonSave(route:WorldRoute,save:GameSnapshot<VehicleState>):Promise<TankHillSaveSelection>{
 const plan=selectTankHillSaveStage(route,save,ownTankHillSourceState);
 if(plan.primary||plan.recovery)await prepareTankHillSaveStage(route,save,plan);
 return plan;
}
export async function prepareCanyonReplay(route:WorldRoute,replay:ReplayData):Promise<boolean>{
 const plan=selectTankHillReplayStage(route,replay,ownTankHillSourceState);
 if(plan)await prepareTankHillReplayStage(route,replay);
 return plan;
}
/** Commit a validated detached JSON transaction while preserving existing
 * nested object identities held by physics/actor/UI callers. No mutation
 * happens until every source stage and final validation has succeeded. */
function commitDetached(target:object,source:object):void{
 const t=target as Record<string,unknown>,s=source as Record<string,unknown>;
 for(const key of Object.keys(t))if(!Object.hasOwn(s,key))delete t[key];
 for(const key of Object.keys(s)){
  const from=s[key],to=Object.hasOwn(t,key)?t[key]:undefined;
  if(from&&to&&typeof from==='object'&&typeof to==='object'&&Array.isArray(from)===Array.isArray(to))commitDetached(to,from);
  else if(key==='__proto__')Object.defineProperty(t,key,{value:from,writable:true,enumerable:true,configurable:true});
  else t[key]=from;
 }
 if(Array.isArray(target)&&Array.isArray(source))target.length=source.length;
}
export function migrateCanyonSave(route: WorldRoute, save: GameSnapshot<VehicleState>, sourceRevision?:string,tankPlan=selectTankHillSaveStage(route,save,ownTankHillSourceState),validateResult?:(snapshot:GameSnapshot<VehicleState>)=>void) {
  const original=[save,save.recovery];
  if(!tankPlan.primary&&!tankPlan.recovery&&original.every(item=>!item||item.canyonVersion===ROAD_GEOMETRY_VERSION))return;
  const work=structuredClone(save);
  const unresolved=preflightHistoricalIr17Save(route,work);
  if(unresolved)throw new SaveError('world',`Historical IR 17 geometry for the ${unresolved} could not be identified safely. The original save is retained; use its original clean source revision.`);
  for (const item of [work,work.recovery]) {
    if (!item || item.canyonVersion === ROAD_GEOMETRY_VERSION) continue;
    const priorPosition={...item.vehicle.position};
    for(const version of migrationVersions(item.canyonVersion)){
      move(route,item.campaign.progressM,item.vehicle.position,item.vehicle,true,version);
      if(version===undefined||version===1){migratePortMannPose(route,item.campaign.progressM,item.vehicle.position,item.vehicle);migratePacificRampPose(route,item.campaign.progressM,item.vehicle.position,item.vehicle);migratePortCollectorPose(route,item.campaign.progressM,item.vehicle.position,item.vehicle);migratePortNorthCollectorPose(route,item.campaign.progressM,item.vehicle.position,item.vehicle);migratePortLanesPose(route,item.campaign.progressM,item.vehicle.position,item.vehicle);}
      for(const rival of item.campaign.rivals){move(route,rival.progressM,rival.vehicle.position,rival.vehicle,false,version);if(version===undefined||version===1){migratePortMannPose(route,rival.progressM,rival.vehicle.position,rival.vehicle);migratePacificRampPose(route,rival.progressM,rival.vehicle.position,rival.vehicle);migratePortCollectorPose(route,rival.progressM,rival.vehicle.position,rival.vehicle);migratePortNorthCollectorPose(route,rival.progressM,rival.vehicle.position,rival.vehicle);migratePortLanesPose(route,rival.progressM,rival.vehicle.position,rival.vehicle);}}
      for(const actor of item.campaign.worldActors?.ground??[]){move(route,actor.progressM,actor.vehicle.position,actor.vehicle,false,version,actor);if(version===undefined||version===1){migratePortMannPose(route,actor.progressM,actor.vehicle.position,actor.vehicle,actor);migratePacificRampPose(route,actor.progressM,actor.vehicle.position,actor.vehicle);migratePortCollectorPose(route,actor.progressM,actor.vehicle.position,actor.vehicle,actor);migratePortNorthCollectorPose(route,actor.progressM,actor.vehicle.position,actor.vehicle);migratePortLanesPose(route,actor.progressM,actor.vehicle.position,actor.vehicle,actor);}}
    }
    migrateIr17SavedPose(route,item.vehicle.position,item.vehicle,item.canyonVersion,item.sourceRevision);
    for(const rival of item.campaign.rivals)migrateIr17SavedPose(route,rival.vehicle.position,rival.vehicle,item.canyonVersion,item.sourceRevision);
    for(const actor of item.campaign.worldActors?.ground??[])migrateIr17SavedPose(route,actor.vehicle.position,actor.vehicle,item.canyonVersion,item.sourceRevision);
    const p=item.vehicle.position;
    if((item.canyonVersion!==2&&item.canyonVersion!==3&&item.canyonVersion!==4&&item.canyonVersion!==5&&item.canyonVersion!==6&&item.canyonVersion!==7&&item.canyonVersion!==8&&item.canyonVersion!==9&&item.canyonVersion!==10&&item.canyonVersion!==11&&item.canyonVersion!==12&&item.canyonVersion!==13&&item.canyonVersion!==14)||p.x!==priorPosition.x||p.y!==priorPosition.y||p.z!==priorPosition.z)item.globalPosition = route.frame.toGlobal(p);
  }
  assertTankHillSaveStageCoverage(route,work,tankPlan,ROAD_GEOMETRY_VERSION);
  if(tankPlan.primary||tankPlan.recovery)migrateTankHillDetachedSaveStage(route,work,tankPlan);
  const marker=ownTankHillSupportMarker(route);
  for(const [i,item] of [work,work.recovery].entries()){
    if(!item||original[i]?.canyonVersion===ROAD_GEOMETRY_VERSION)continue;
    item.canyonVersion=ROAD_GEOMETRY_VERSION;
    if(sourceRevision)item.sourceRevision=sourceRevision;else delete item.sourceRevision;
    if(marker)item.tankHillSupportSha256=marker;else delete item.tankHillSupportSha256;
  }
  // Commit only after every old source stage, player/recovery/actor and
  // absolute attachment could be safely established. No partial retag.
  validateResult?.(work);commitDetached(save,work);
}

export function migrateCanyonReplay(route: WorldRoute, replay: ReplayData, sourceRevision?:string,tankPlan=selectTankHillReplayStage(route,replay,ownTankHillSourceState)) {
  if (replay.canyonVersion === ROAD_GEOMETRY_VERSION) return;
  const work=structuredClone(replay);
  if(preflightHistoricalIr17Replay(route,work))throw new Error('Historical IR 17 replay geometry could not be identified safely. The original recording is retained; use its original clean source revision.');
  for (const frame of work.frames) {
    for (const car of frame.vehicles)for(const version of migrationVersions(work.canyonVersion)){move(route,frame.progressM,car,car,car.id==='player',version,car.actorKind?'replay':undefined);if(version===undefined||version===1){migratePortMannPose(route,frame.progressM,car,car,undefined,car.id==='player'?85:1500);migratePacificRampPose(route,frame.progressM,car,car,car.id==='player'?85:1500);migratePortCollectorPose(route,frame.progressM,car,car,undefined,car.id==='player'?85:1500);migratePortNorthCollectorPose(route,frame.progressM,car,car,car.id==='player'?85:1500);migratePortLanesPose(route,frame.progressM,car,car,undefined,car.id==='player'?85:1500);}}
  }
  migrateIr17RecordedPoses(route,work,work.canyonVersion,work.sourceRevision);
  assertTankHillReplayStageCoverage(route,work,tankPlan);
  if(tankPlan)migrateTankHillReplayStage(route,work);
  work.canyonVersion=ROAD_GEOMETRY_VERSION;
  if(sourceRevision)work.sourceRevision=sourceRevision;else delete work.sourceRevision;
  const marker=ownTankHillSupportMarker(route);if(marker)work.tankHillSupportSha256=marker;else delete work.tankHillSupportSha256;
  // The public source helpers also support small synthetic pose-only test
  // fixtures. Every full production envelope is revalidated before commit.
  if(replay.version===1&&typeof replay.datasetId==='string'&&typeof replay.routeHash==='string')validateReplayData(work,replay.datasetId,replay.routeHash);
  commitDetached(replay,work);
}
