/** Geometry v16→v17, WR023, including the earlier live-v2 local
 * support discrepancy that the intervening highway migrations did not fix.
 * Preserve the vehicle's height relative to the actual old/new streamed
 * pavement or terrain. The raw elevation source is not the formed surface. */
import old from './generated/ir17-v15-surface.json';
import next from './generated/ir17-corrected-surface.json';
import live from './generated/ir17-live-v2-surface.json';
import peer from './generated/ir17-peer-corrected-v2-surface.json';
import early from './generated/ir17-early-historical-surface.json';
import {historicalIr17Origin,historicalIr17Policy,isHistoricalIr17Version} from './generated/ir17-historical-sources';
import {linkPlans} from './road-links';
import {SurfaceSampler,type IndexedSurface} from './surface-sampler';
import type {WorldRoute} from './route';
import type {Vec3} from './geodesy';
import type {VehicleState} from '../vehicles/types';
import {getVehicleDefinition} from '../vehicles/definitions';
import type {ReplayData} from '../race/replay';
import type {GameSnapshot} from '../storage/save';
type AttachedPose={service?:VehicleState['service'];presentation?:{service:VehicleState['service']}};
type SupportPose=AttachedPose&{definitionId?:string;carId?:string;wheels?:object};
type Origin='own'|'live'|'early';
type Vote='own'|'live'|'corrected'|'unknown';
type Receipt=typeof old;
const contexts=new WeakMap<WorldRoute,Context|null>();
type Transform=ReturnType<WorldRoute['frame']['transformTo']>;
type Frames={native:WorldRoute;toNative:Transform;toJoined:Transform};
const framesByRoute=new WeakMap<WorldRoute,Frames|null>();
function frames(route:WorldRoute):Frames|null{
 const cached=framesByRoute.get(route);if(cached!==undefined)return cached;
 const native=route.sections.length?route.sections.find(s=>s.route.id===old.routeId)?.route:route;
 const result=native?.id===old.routeId?{native,toNative:route.frame.transformTo(native.frame),toJoined:native.frame.transformTo(route.frame)}:null;
 framesByRoute.set(route,result);return result;
}
type Context={native:WorldRoute;old:SurfaceSampler;next:SurfaceSampler;live:SurfaceSampler;peer:SurfaceSampler;early:SurfaceSampler};
function surfaces(receipt:Receipt):IndexedSurface[]{
 return [receipt.surfaces.terrain,receipt.surfaces.road,receipt.surfaces.shoulder];
}
function context(route:WorldRoute):Context|null{
 const found=contexts.get(route);if(found!==undefined)return found;
 const section=frames(route)?.native;
 let result:Context|null=null;
 if(section?.id===old.routeId&&section.verifiedPackageSha===old.routeSha256&&next.routeSha256===old.routeSha256&&live.routeSha256===old.routeSha256&&peer.routeSha256===old.routeSha256&&early.routeSha256===old.routeSha256){
  const source=linkPlans(section,107600,108400).find(g=>g.spec.id===old.groupId)?.links.find(l=>l.spec.id===old.source.id);
  // Verify exact retained source/row profile, not merely a reused road ID.
  if(source&&source.spec.name===old.source.name&&source.spec.points.length===old.source.points.length&&source.spec.points.every((p,i)=>p.every((v,k)=>v===old.source.points[i]![k]))&&source.rows.length===next.rows.length&&source.rows.every((r,i)=>{
    const row=next.rows[i]!;return Math.abs(r.u-row[0]!)<.002&&Math.abs(r.x-row[1]!)<.002&&Math.abs(r.y-row[2]!)<.002&&Math.abs(r.z-row[3]!)<.002&&Math.abs(r.tilt-row[4]!)<.002;
  }))result={native:section,old:new SurfaceSampler(surfaces(old),8),next:new SurfaceSampler(surfaces(next),8),live:new SurfaceSampler(surfaces(live),8),peer:new SurfaceSampler(surfaces(peer),8),early:new SurfaceSampler(surfaces(early),8)};
 }
 contexts.set(route,result);return result;
}
/** The frozen rectangle is deliberately wider than the crop/link; unchanged
 * neighboring surfaces give zero delta and arbitrary remote poses are rejected.
 * A local native-frame shift preserves the actual road-relative vertical
 * offset. Ground vehicle replay frames can be airborne: preserve the same
 * altitude over the old support even in a long fall. Aircraft are not passed
 * to this ground-vehicle helper, and we do not snap a pose to the surface. */
function localAt(route:WorldRoute,position:Vec3):{frame:Frames;local:Vec3}|undefined{
 if(![position.x,position.y,position.z].every(Number.isFinite))return;
 // Fast geographical filter: do not prepare the frozen meshes for remote poses.
 const frame=frames(route);if(!frame)return;
 const local=frame.toNative.point(position),[x0,x1,z0,z1]=old.bounds;
 if(local.x<x0!||local.x>x1!||local.z<z0!||local.z>z1!)return;
 return {frame,local};
}
function sourceSampler(c:Context,origin:Origin):SurfaceSampler{return origin==='live'?c.live:origin==='early'?c.early:c.old;}
function poseDelta(c:Context,local:Vec3,origin:Origin):number|undefined{
 const support=sourceSampler(c,origin).sample(local.x,local.z,-Infinity,local.y+.35);
 if(!support)return;
 const h=support.height;
 // The selected old support has to continue in the fixed scene at the same
 // horizontal position. A missing or ambiguous surface is not a migration.
 const corrected=c.next.sample(local.x,local.z,h-5,h+5);
 if(!corrected||(support.surfaceIndex===0)!==(corrected.surfaceIndex===0))return;
 return corrected.height-h;
}
export function migrateIr17Pose(route:WorldRoute,position:Vec3,pose:AttachedPose={},origin:Origin='own'):boolean{
 const place=localAt(route,position);if(!place)return false;
 const {frame,local}=place,c=context(route);if(!c)return false;
 const dy=poseDelta(c,local,origin);if(dy===undefined||Math.abs(dy)<.01)return false;
 const moved=frame.toJoined.point({...local,y:local.y+dy});
 const delta={x:moved.x-position.x,y:moved.y-position.y,z:moved.z-position.z};
 Object.assign(position,moved);
 // Trailer centres are tractor-relative and retain their stored offsets.
 // The absolute support truck pose follows the same shift to retain the
 // connection and gap to its vehicle.
 const truck=(pose.service??pose.presentation?.service)?.truck;
 if(truck){truck.x+=delta.x;truck.y+=delta.y;truck.z+=delta.z;}
 return true;
}

/** A bare v2 does not identify the live main or a private corrected peer.
 * Use physical contact evidence and the exact competing support heights.
 * When plausible origins overlap, preserve the pose rather than guess. */
function contactErrors(route:WorldRoute,position:Vec3,pose:SupportPose){
 const place=localAt(route,position);if(!place)return;
 const id=pose.definitionId??pose.carId;if(!id||!pose.wheels)return;
 const wheels=Object.values(pose.wheels) as Array<{grounded?:boolean;compressionM?:number}|undefined>;
 if(wheels.filter(w=>w?.grounded??((w?.compressionM??0)>.01)).length<2)return;
 let expected:number;try{expected=getVehicleDefinition(id).cogHeightM+.12;}catch{return;}
 const c=context(route);if(!c)return;
 const {x,y,z}=place.local;
 const heights=[c.live,c.old,c.peer,c.next].map(s=>s.sampleHeight(x,z));
 if(heights.some(h=>h===undefined))return;
 const [lh,oh,ph,nh]=heights as number[];
 return {live:Math.abs(y-lh!-expected),own:Math.abs(y-oh!-expected),
  peer:Math.abs(y-ph!-expected),next:Math.abs(y-nh!-expected),liveOwnDifference:Math.abs(lh!-oh!)};
}
type ContactErrors=ReturnType<typeof contactErrors>;
function vote(e:ContactErrors):Vote{
 if(!e)return 'unknown';
 const older=Math.min(e.live,e.own),corrected=Math.min(e.peer,e.next);
 if(corrected<=.25&&corrected+.2<older)return 'corrected';
 if(older>.25||older+.2>=corrected)return 'unknown';
 if(e.liveOwnDifference<.01)return 'live'; // same support within migration resolution
 if(Math.abs(e.live-e.own)<.15)return 'unknown';
 return e.live<e.own?'live':'own';
}
const correctedRevisions=new Set<string>([next.revision,peer.revision,'c5ef79be2c350ff26597b998617fef7504d628d3','d142fc10485e392848807700a7b1a331b2414277','befe94df3eab7e161abe3ab423405d36b1e09920','98bce122d7ca99680763d0fcaea5f8b69a73cea5']);
function isCorrectedRevision(revision:string|undefined):boolean{return revision!==undefined&&correctedRevisions.has(revision);}
function knownOwnVersion(version:number|undefined){return version===15||version===16;}
function relabelledLive(e:ContactErrors){
 // A prior import may have been stamped v15/v16 without moving this local
 // pose. Recover clearly live-height contacts even from that known-own file.
 return e!==undefined&&e.live<=.22&&e.live+.55<e.own;
}
/** Exact v3–14 source revisions select their verified historical support.
 * Respect clearly relabelled live contacts from before a prior local fix,
 * using the same strong contact evidence as the published v15/v16 path. */
function historicalSavedOrigin(route:WorldRoute,position:Vec3,pose:SupportPose,version:number|undefined,revision?:string):Origin|undefined{
 const known=historicalIr17Origin(version,revision);
 return known==='own'&&relabelledLive(contactErrors(route,position,pose))?'live':known;
}
function recordedEvidence(route:WorldRoute,replay:ReplayData,knownOwn:boolean){
 let lv=0,ow=0,co=0,rel=0;
 for(const frame of replay.frames){
  let l=false,o=false,c=false,r=false;
  for(const car of frame.vehicles){
   const e=contactErrors(route,car,car),v=vote(e);l ||=v==='live';o ||=v==='own';c ||=v==='corrected';
   if(knownOwn)r ||=relabelledLive(e);
  }
  lv+=Number(l);ow+=Number(o);co+=Number(c);rel+=Number(r);
 }
 return {lv,ow,co,rel};
}
function historicalRecordedOrigin(route:WorldRoute,replay:ReplayData,version:number|undefined,revision?:string):Origin|undefined{
 const known=historicalIr17Origin(version,revision);
 if(known==='own'){
  const {ow,co,rel}=recordedEvidence(route,replay,true);
  if(rel>=3&&!ow&&!co)return 'live';
 }
 return known;
}
/** An unresolved source is relevant only at an actual changed support, not
 * simply any point inside the wide receipt rectangle. Include the highest
 * support and the contact-height delta so a buried/partially airborne old
 * pose is not silently certified unchanged. */
function supportAffected(c:Context,local:Vec3,origin:Origin):boolean{
 const before=sourceSampler(c,origin).sample(local.x,local.z),after=c.next.sample(local.x,local.z);
 if(!before||!after)return before!==undefined||after!==undefined;
 if((before.surfaceIndex===0)!==(after.surfaceIndex===0)||Math.abs(before.height-after.height)>=.01)return true;
 const dy=poseDelta(c,local,origin);return dy!==undefined&&Math.abs(dy)>=.01;
}
function unresolvedHistoricalPose(route:WorldRoute,position:Vec3,version:number|undefined,revision:string|undefined,origin:Origin|undefined):boolean{
 const place=localAt(route,position);if(!place)return false;
 const c=context(route);
 // The section is present and this pose is local, but its support identity
 // could not be established. Fail closed rather than stamp current geometry.
 if(!c)return true;
 const affected=origin?supportAffected(c,place.local,origin):(['early','own','live'] as const).some(o=>supportAffected(c,place.local,o));
 const usable=origin!==undefined&&poseDelta(c,place.local,origin)!==undefined;
 return historicalIr17Policy(version,revision,affected,usable)==='unresolved';
}
/** Preflight the *whole* historical save before the general migration
 * dispatcher touches any vehicle, marker, or separately persisted recovery. */
export function preflightHistoricalIr17Save(route:WorldRoute,save:GameSnapshot<VehicleState>):string|undefined{
 for(const [item,label] of [[save,'player'],[save.recovery,'recovery']] as const){
  if(!item||!isHistoricalIr17Version(item.canyonVersion))continue;
  const unresolved=(position:Vec3,pose:SupportPose)=>unresolvedHistoricalPose(route,position,item.canyonVersion,item.sourceRevision,historicalSavedOrigin(route,position,pose,item.canyonVersion,item.sourceRevision));
  if(unresolved(item.vehicle.position,item.vehicle))return label;
  for(const rival of item.campaign.rivals)if(unresolved(rival.vehicle.position,rival.vehicle))return label+' rival';
  for(const actor of item.campaign.worldActors?.ground??[])if(unresolved(actor.vehicle.position,actor.vehicle))return label+' ground actor';
 }
}
export function preflightHistoricalIr17Replay(route:WorldRoute,replay:ReplayData):string|undefined{
 if(!isHistoricalIr17Version(replay.canyonVersion))return;
 const origin=historicalRecordedOrigin(route,replay,replay.canyonVersion,replay.sourceRevision);
 for(const frame of replay.frames)for(const car of frame.vehicles)if(unresolvedHistoricalPose(route,car,replay.canyonVersion,replay.sourceRevision,origin))return 'replay vehicle';
}

export function migrateIr17SavedPose(route:WorldRoute,position:Vec3,pose:SupportPose,version:number|undefined,revision?:string):boolean{
 if(isCorrectedRevision(revision))return false;
 if(isHistoricalIr17Version(version)){const origin=historicalSavedOrigin(route,position,pose,version,revision);return origin!==undefined&&migrateIr17Pose(route,position,pose,origin);}
 if(revision===live.revision)return migrateIr17Pose(route,position,pose,'live');
 if(knownOwnVersion(version)){
  const e=contactErrors(route,position,pose);
  if(relabelledLive(e))return migrateIr17Pose(route,position,pose,'live');
  if(!revision&&vote(e)==='corrected')return false;
  return migrateIr17Pose(route,position,pose,'own');
 }
 if(version!==2||revision)return false;
 const origin=vote(contactErrors(route,position,pose));
 return (origin==='live'||origin==='own')&&migrateIr17Pose(route,position,pose,origin);
}
/** One recording comes from one rendered source. Multiple positive suspension
 * contacts can identify old live support even when other frames are airborne
 * or locally aliased. Conflicting evidence means no inferred migration. */
export function migrateIr17RecordedPoses(route:WorldRoute,replay:ReplayData,version:number|undefined,revision?:string):boolean{
 if(isCorrectedRevision(revision))return false;
 if(isHistoricalIr17Version(version)){
  const origin=historicalRecordedOrigin(route,replay,version,revision);if(!origin)return false;
  let changed=false;for(const frame of replay.frames)for(const car of frame.vehicles)changed=migrateIr17Pose(route,car,car,origin)||changed;return changed;
 }
 const knownOwn=knownOwnVersion(version);
 let origin:Origin|undefined=revision===live.revision?'live':knownOwn?'own':undefined;
 if(!origin&&(version!==2||revision))return false;
 if(!origin||knownOwn){
  const {lv,ow,co,rel}=recordedEvidence(route,replay,knownOwn);
  if(knownOwn){if(rel>=3&&!ow&&!co)origin='live';else if(!revision&&co>=3&&!lv&&!ow)return false;}
  else if(co||lv&&ow) return false;
  else if(lv>=3)origin='live';else if(ow>=3)origin='own';
  else return false;
 }
 if(!origin)return false;
 let changed=false;
 for(const frame of replay.frames)for(const car of frame.vehicles)changed=migrateIr17Pose(route,car,car,origin)||changed;
 return changed;
}
