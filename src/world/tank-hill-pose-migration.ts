/** Tank Hill old/new streamed support migration. The final source model
 * changes height and lane direction, so an unversioned vertical snap is not
 * sufficient. Use actual installed meshes and the previous route stations. */
import {SurfaceSampler,type IndexedSurface} from './surface-sampler';
import {twoWayLayout} from './carriageway';
import {eastHasExtra} from './lane-survey';
import {TANK_HILL} from './generated/tank-hill';
import {TANK_HILL_RECEIPT_BOUNDS,TANK_HILL_RECEIPT_ACTIVE} from './generated/tank-hill-receipt-bounds';
import {decodeTankHillReceipt,decodeTankHillSurface,decodeTankHillSolids} from './tank-hill-receipt-codec';
import {TANK_HILL_MIGRATION_SCOPE} from './tank-hill';
import type {WorldRoute} from './route';
import type {Vec3,Quaternion,Geodetic} from './geodesy';
import type {VehicleState,SupportTruckState} from '../vehicles/types';
import type {WorldGroundActor} from '../ai/world-actors';
import {getVehicleDefinition} from '../vehicles/definitions';
import {tankHillObstacleCheck,type TankHillBody} from './tank-hill-obstructions';
import {SUPPORT_TRUCK,supportTruckVisible} from '../vehicles/service';
import {placeSupportTruck} from '../app/support-truck';
import {tankHillRigUnits,type TankHillRigUnit} from './tank-hill-trailer-support';
import {TANK_HILL_OWN_CORRECTED_SUPPORT_SHA256,TANK_HILL_OWN_PRIOR_SOURCE} from './tank-hill-historical-sources';
export interface TankHillReceipt {
 readonly routeId:string;readonly routeSha256:string;readonly origin:Geodetic;readonly joinedSha256:string;
 readonly bounds:readonly number[];readonly activeCellM?:number;readonly activeCells?:readonly string[];readonly rows:readonly (readonly number[])[];
 readonly surfaces:{readonly terrain:IndexedSurface;readonly road:IndexedSurface;readonly shoulder:IndexedSurface};
 readonly structure?:IndexedSurface;readonly obstacles?:IndexedSurface;readonly water?:IndexedSurface;readonly solids?:ArrayLike<number>;
}
type Pose={heading:number;rotation?:Quaternion;velocity?:Vec3;angularVelocity?:Vec3;trailerPoses?:number[];hitches?:number[];steer?:number;steeringAngleRad?:number;definitionId?:string;carId?:string;service?:VehicleState['service'];presentation?:{service:VehicleState['service']}};
type Transform=ReturnType<WorldRoute['frame']['transformTo']>;
type PreviousRow=Vec3&{s:number;width:number};
const section=(route:WorldRoute)=>route.sections.length?route.sections.find(s=>s.route.id===TANK_HILL.routeId)?.route:route;
export function ownTankHillSupportMarker(route:WorldRoute):string|undefined{const native=section(route);return native?.id===TANK_HILL.routeId&&native.data.tankHillModel&&native.verifiedPackageSha===TANK_HILL_OWN_PRIOR_SOURCE.nativePackageSha256?TANK_HILL_OWN_CORRECTED_SUPPORT_SHA256:undefined;}
const sampler=(r:TankHillReceipt)=>new SurfaceSampler([r.surfaces.terrain,r.surfaces.road,r.surfaces.shoulder,...(r.structure?[r.structure]:[])],8);
function previousRoad(rows:readonly PreviousRow[],p:Vec3,hint?:number,radius=100){
 let best:undefined|{s:number;x:number;z:number;y:number;width:number;lateral:number;heading:number;distance:number};
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1]!,b=rows[i]!;if(hint!==undefined&&(b.s<hint-radius||a.s>hint+radius))continue;const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);if(length<.001)continue;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/(length*length))),x=a.x+dx*t,z=a.z+dz*t,
    distance=Math.hypot(p.x-x,p.z-z);
  if(!best||distance<best.distance)best={s:a.s+(b.s-a.s)*t,width:a.width+(b.width-a.width)*t,x,z,y:a.y+(b.y-a.y)*t,lateral:((p.x-x)*dz-(p.z-z)*dx)/length,heading:Math.atan2(dx,dz),distance};
 }
 return best;
}
/** Preserve relative position within the original traffic direction, rather
 * than sending the old eastbound passing lane into new oncoming traffic.
 * Compress only the painted lane block, preserving shoulder excursion.
 * A formerly legal car retains sufficient room between the paint edges. */
export function tankHillLateral(l:number,oldWidth:number,newWidth:number,oldExtra:boolean,newExtra:boolean,vehicleWidthM=1.9):number{
 const a=twoWayLayout(oldWidth,oldExtra),b=twoWayLayout(newWidth,newExtra),east=l>=a.centreLineM;
 if(l>a.rightEdgeM)return l-a.rightEdgeM+b.rightEdgeM;
 if(l<a.leftEdgeM)return l-a.leftEdgeM+b.leftEdgeM;
 const low=east?a.centreLineM:a.leftEdgeM,high=east?a.rightEdgeM:a.centreLineM,
  nextLow=east?b.centreLineM:b.leftEdgeM,nextHigh=east?b.rightEdgeM:b.centreLineM;
 const at=nextLow+(l-low)/(high-low||1)*(nextHigh-nextLow),margin=vehicleWidthM/2+.1;
 return l>=low+margin&&l<=high-margin&&nextHigh-nextLow>=2*margin?
  Math.max(nextLow+margin,Math.min(nextHigh-margin,at)):at;
}
function rotatePose(p:Pose,position:Vec3,newPosition:Vec3,turn:number){
 const c=Math.cos(turn),s=Math.sin(turn),u=Math.cos(turn/2),v=Math.sin(turn/2);
 const rotateQ=(q:Quaternion):Quaternion=>({x:u*q.x+v*q.z,y:u*q.y+v*q.w,z:u*q.z-v*q.x,w:u*q.w-v*q.y});
 const rotateV=(q:Vec3):Vec3=>({x:q.x*c+q.z*s,y:q.y,z:q.z*c-q.x*s});
 p.heading+=turn;if(p.rotation)p.rotation=rotateQ(p.rotation);
 if(p.velocity)p.velocity=rotateV(p.velocity);if(p.angularVelocity)p.angularVelocity=rotateV(p.angularVelocity);
 if(p.trailerPoses)for(let i=0;i+16<p.trailerPoses.length;i+=17)for(const k of [i+7,i+10]){
  const a=p.trailerPoses[k]!,b=p.trailerPoses[k+2]!;p.trailerPoses[k]=a*c+b*s;p.trailerPoses[k+2]=b*c-a*s;
 }
 Object.assign(position,newPosition);
}
interface Context {native:WorldRoute;toNative:Transform;toJoined:Transform;old:SurfaceSampler;next:SurfaceSampler;groundNext:SurfaceSampler;rows:PreviousRow[];joinedRows:PreviousRow[];bounds:readonly number[];active?:Set<string>;cellM?:number;waterNext?:SurfaceSampler;obstructed:ReturnType<typeof tankHillObstacleCheck>}
export function tankHillContext(route:WorldRoute,old:TankHillReceipt,next:TankHillReceipt):Context|undefined{
 const native=section(route);
 if(!native||native.id!==TANK_HILL.routeId||!native.data.tankHillModel||!native.verifiedPackageSha||old.routeSha256!==native.verifiedPackageSha||next.routeSha256!==native.verifiedPackageSha)return;
 if(old.routeId!==native.id||next.routeId!==native.id||old.joinedSha256!==next.joinedSha256||old.bounds.some((v,i)=>v!==next.bounds[i])||old.origin.lat!==native.frame.origin.lat||old.origin.lon!==native.frame.origin.lon||old.origin.height!==native.frame.origin.height||next.origin.lat!==native.frame.origin.lat||next.origin.lon!==native.frame.origin.lon||next.origin.height!==native.frame.origin.height)return;
 // Validate exact current route rows before accepting the historical support.
 const points=native.data.points.filter(p=>p.chainage>=TANK_HILL.scope[0]-210&&p.chainage<=TANK_HILL.scope[1]+210);
 if(points.length!==next.rows.length||points.some((p,i)=>[p.chainage,p.lat,p.lon,p.height,p.width].some((v,k)=>v!==next.rows[i]![k])))return;
 if(old.activeCellM!==next.activeCellM||JSON.stringify(old.activeCells)!==JSON.stringify(next.activeCells))return;
 const active=old.activeCells&&new Set(old.activeCells);
 const rows=old.rows.map(q=>({...native.frame.toLocal({lat:q[1]!,lon:q[2]!,height:q[3]!}),s:q[0]!,width:q[4]!}));
 if(rows.length<2)return;
 const toJoined=native.frame.transformTo(route.frame),joinedRows=rows.map(p=>({...toJoined.point(p),s:p.s,width:p.width}));
 return {native,toNative:route.frame.transformTo(native.frame),toJoined,old:sampler(old),next:sampler(next),groundNext:new SurfaceSampler([next.surfaces.terrain],8),bounds:old.bounds,rows,joinedRows,active,cellM:old.activeCellM,waterNext:next.water?new SurfaceSampler([next.water],8):undefined,obstructed:tankHillObstacleCheck(next.obstacles,next.solids)};
}
function migrateSingleTankHillPose(context:Context,position:Vec3,pose:Pose,actor?:WorldGroundActor,body?:TankHillBody):boolean{
 const {native,toNative,toJoined,bounds,rows}=context,p=toNative.point(position),[x0,x1,z0,z1]=bounds;
 if(![p.x,p.y,p.z].every(Number.isFinite)||p.x<x0!||p.x>x1!||p.z<z0!||p.z>z1!)return false;
 if(context.active&&context.cellM&&!context.active.has(Math.floor(p.x/context.cellM)+','+Math.floor(p.z/context.cellM)))return false;
 // A full sparse receipt proves every discarded cell unchanged. A pose in
 // an affected cell without either actual support is genuinely unknown;
 // preserve the file rather than stamp a false successful migration.
 const unknown=():false=>{if(context.active)throw Error('Historical Tank Hill pose has no verified continuing support');return false;};
 const support=context.old.sample(p.x,p.z,-Infinity,p.y+.35);if(!support)return unknown();
 let def=body;
 if(!def)try{def=getVehicleDefinition(pose.definitionId??pose.carId??'');}catch{/* legacy unknown width */}
 const dir=toNative.direction({x:Math.sin(pose.heading),y:0,z:Math.cos(pose.heading)}),heading=Math.atan2(dir.x,dir.z);
 const unsafe=(q:Vec3,turn=0)=>{
  const wet=context.waterNext?.sampleHeight(q.x,q.z);
  return context.obstructed(q,heading+turn,def)||wet!==undefined&&wet>q.y-(def?.cogHeightM??.5)+.15;
 };
 if(support.surfaceIndex>=3){
  // A previous elevated structure (notably the demolished rail bridge)
  // cannot be reinterpreted as an airborne car over the old highway.
  const same=context.next.sample(p.x,p.z,support.height-.03,support.height+.03);
  return same&&same.surfaceIndex>=3&&!unsafe(p)?false:unknown();
 }
 if(support.surfaceIndex===0){
  // Nearby terrain is still terrain; do not convert a car on a rail bed or
  // away from the highway into a moving highway-lane vehicle.
  const ground=context.groundNext.sampleHeight(p.x,p.z);
  if(ground===undefined)return unknown();const target={...p,y:p.y+ground-support.height};
  if(unsafe(target))return unknown();if(Math.abs(ground-support.height)<.01)return false;
  rotatePose(pose,position,toJoined.point(target),0);return true;
 }
 const old=previousRoad(rows,p),[lo,hi]=TANK_HILL_MIGRATION_SCOPE;
 if(!old||old.s<lo-10||old.s>hi+10||old.distance>old.width/2+3){
  const same=context.next.sample(p.x,p.z,support.height-.03,support.height+.03);
  return same&&same.surfaceIndex!==0&&!unsafe(p)?false:unknown();
 }
 const b=native.sample(old.s),oldExtra=eastHasExtra({id:native.id},old.s),nextExtra=eastHasExtra(native,old.s);
 const width=def?.widthM??1.9;
 const lateral=tankHillLateral(old.lateral,old.width,b.width,oldExtra,nextExtra,width),x=b.x+Math.cos(b.heading)*lateral,z=b.z-Math.sin(b.heading)*lateral;
 const after=context.next.sample(x,z,b.y-1,b.y+1);
 if(!after||after.surfaceIndex===0||after.surfaceIndex>=3)return unknown();
 const target={x,y:after.height+p.y-support.height,z},turn=Math.atan2(Math.sin(b.heading-old.heading),Math.cos(b.heading-old.heading));
 if(unsafe(target,turn))return unknown();const next=toJoined.point(target);
 if(Math.hypot(next.x-position.x,next.y-position.y,next.z-position.z)<.005&&Math.abs(turn)<1e-4)return false;
 rotatePose(pose,position,next,turn);
 if(actor){actor.laneOffsetM=tankHillLateral(actor.laneOffsetM,old.width,b.width,oldExtra,nextExtra,width);delete actor.laneLimitsM;}
 return true;
}

const SUPPORT_BODY:TankHillBody={lengthM:SUPPORT_TRUCK.lengthM,widthM:SUPPORT_TRUCK.widthM,heightM:2.45,cogHeightM:-.45};
const visibleTruck=(pose:Pose):SupportTruckState|undefined=>{const service=pose.service??pose.presentation?.service;return service&&supportTruckVisible(service)?service.truck:undefined;};
function affected(context:Context,joined:Vec3,radius=0):boolean{
 const p=context.toNative.point(joined),[x0,x1,z0,z1]=context.bounds;
 if(!Number.isFinite(p.x+p.z+radius)||p.x+radius<x0!||p.x-radius>=x1!||p.z+radius<z0!||p.z-radius>=z1!)return false;
 if(!context.active||!context.cellM)return true;
 const cell=context.cellM;
 for(let x=Math.floor((p.x-radius)/cell);x<=Math.floor((p.x+radius)/cell);x++)for(let z=Math.floor((p.z-radius)/cell);z<=Math.floor((p.z+radius)/cell);z++)if(context.active.has(x+','+z))return true;
 return false;
}
function nativeHeading(context:Context,h:number){const d=context.toNative.direction({x:Math.sin(h),y:0,z:Math.cos(h)});return Math.atan2(d.x,d.z);}
function truckOverlap(context:Context,player:Vec3,heading:number,def:TankHillBody|undefined,truck:SupportTruckState){
 const p=context.toNative.point(player),t=context.toNative.point(truck),h=nativeHeading(context,truck.heading);
 return tankHillObstacleCheck(undefined,[t.x,t.y+.45,t.z,SUPPORT_TRUCK.lengthM/2,SUPPORT_TRUCK.widthM/2,2.45,0,Math.PI/2-h])(p,nativeHeading(context,heading),def);
}
/** A mobile-service truck has an independent longitudinal gap and wheel
 * plane. Do not translate it with the player's rigid pose. Reconstruct its
 * actual own road support and all six wheel contacts when changed, and
 * reject any newly overlapping or unverifiable arrangement atomically. */
function migrateTankHillServicePose(context:Context,position:Vec3,pose:Pose,actor?:WorldGroundActor):boolean{
 const truck=visibleTruck(pose);
 if(!truck)return migrateSingleTankHillPose(context,position,pose,actor);
 const playerAffected=affected(context,position),truckAffected=affected(context,truck);
 if(!playerAffected&&!truckAffected)return false;
 const detached=structuredClone(pose),p={...position},a=actor&&structuredClone(actor),nextTruck=visibleTruck(detached)!;
 const playerMoved=migrateSingleTankHillPose(context,p,detached,a);
 const unknown=():never=>{throw Error('Historical Tank Hill service truck has no verified continuing support');};
 const oldPlayer=previousRoad(context.rows,context.toNative.point(position)),oldTruck=previousRoad(context.rows,context.toNative.point(truck));
 if(!oldPlayer||!oldTruck||Math.abs(oldTruck.s-oldPlayer.s-truck.gapM)>3||Math.abs(oldTruck.lateral-truck.lateralM)>1.5)return unknown();
 let truckMoved=false;
 if(truckAffected){
  const q=context.toNative.point(truck),support=context.old.sample(q.x,q.z,-Infinity,q.y+.35);
  if(!support||support.surfaceIndex<1||support.surfaceIndex>2||Math.abs(q.y-support.height)>.35)return unknown();
  truckMoved=migrateSingleTankHillPose(context,nextTruck,nextTruck,undefined,SUPPORT_BODY);
  if(truckMoved){
   const target=context.toNative.point(nextTruck),projected=context.native.project(target.x,target.z,oldTruck.s,100);
   if(Math.abs(projected.chainage-oldTruck.s)>3)return unknown();
   const local={...nextTruck,...target,gapM:0,lateralM:projected.lateral};let wheels=0;
   // Uses exactly the game's own support truck wheel-plane fit, requiring
   // actual corrected road/shoulder at every wheel instead of fallback.
   placeSupportTruck({service:{...(detached.service??detached.presentation!.service),truck:local}} as VehicleState,context.native,projected.chainage,(x,z,y)=>{
    const s=context.next.sample(x,z,y-1,y+1);if(!s||s.surfaceIndex<1||s.surfaceIndex>2)return undefined;wheels++;return s.height;
   });
   if(wheels!==6||Math.abs(local.y-target.y)>.35)return unknown();
   if(context.obstructed(local,local.heading,SUPPORT_BODY))return unknown();
   const water=context.waterNext?.sampleHeight(local.x,local.z);if(water!==undefined&&water>local.y+.15)return unknown();
   const global=context.toJoined.point(local),d=context.toJoined.direction({x:Math.sin(local.heading),y:0,z:Math.cos(local.heading)});
   Object.assign(nextTruck,local,global,{heading:Math.atan2(d.x,d.z),rotation:local.rotation?context.toJoined.rotation(local.rotation):undefined});
  }
 }
 if(!playerMoved&&!truckMoved)return false;
 const np=context.toNative.point(p),nt=context.toNative.point(nextTruck),newPlayer=context.native.project(np.x,np.z,oldPlayer.s,100),newTruck=context.native.project(nt.x,nt.z,oldTruck.s,100);
 if(Math.abs(newPlayer.chainage-oldPlayer.s)>=95||Math.abs(newTruck.chainage-oldTruck.s)>=95)return unknown();
 nextTruck.gapM=truck.gapM+(newTruck.chainage-oldTruck.s)-(newPlayer.chainage-oldPlayer.s);
 if(truckMoved)nextTruck.lateralM=newTruck.lateral;
 let def:TankHillBody|undefined;try{def=getVehicleDefinition(pose.definitionId??pose.carId??'');}catch{/* legacy car envelope */}
 if(!truckOverlap(context,position,pose.heading,def,truck)&&truckOverlap(context,p,detached.heading,def,nextTruck))throw Error('Historical Tank Hill service truck would overlap the migrated player');
 const phase=(detached.service??detached.presentation!.service).phase;
 if(phase==='connecting'||phase==='transferring'){
  const reach=nextTruck.boom>0?SUPPORT_TRUCK.boomReleaseM:SUPPORT_TRUCK.boomReachM;
  if(Math.abs(nextTruck.gapM)>reach||Math.hypot(nextTruck.gapM,newTruck.lateral-newPlayer.lateral)>8||nextTruck.side*(newTruck.lateral-newPlayer.lateral)<0)return unknown();
 }
 const owns=(pose as Pose&{position?:Vec3}).position===position;
 Object.assign(pose,detached);Object.assign(position,p);if(owns)(pose as Pose&{position:Vec3}).position=position;
 if(actor&&a&&playerMoved){actor.laneOffsetM=a.laneOffsetM;if(a.laneLimitsM)actor.laneLimitsM=a.laneLimitsM;else delete actor.laneLimitsM;}
 return true;
}

const rigRadius=(u:TankHillRigUnit)=>Math.hypot(u.body.lengthM/2,u.body.widthM/2)+.3;
function rigAffected(context:Context,units:readonly TankHillRigUnit[]):boolean{
 return units.some(u=>affected(context,u.center,rigRadius(u))||u.wheels.some(w=>affected(context,w.contact)));
}
/** Exact stored/reconstructed articulated tail anchors must retain actual
 * road or terrain below each previously supporting wheel, actual body
 * clearance and possible suspension travel. Ambiguous rigs fail closed;
 * relative coupling geometry is never moved independently. */
function verifyRigSupport(context:Context,old:readonly TankHillRigUnit[],next:readonly TankHillRigUnit[]){
 const unknown=():never=>{throw Error('Historical Tank Hill articulated trailer has no verified continuing wheel/body support');};
 if(old.length!==next.length)return unknown();
 for(let i=0;i<old.length;i++){
  const a=old[i]!,b=next[i]!,moved=Math.hypot(a.center.x-b.center.x,a.center.y-b.center.y,a.center.z-b.center.z)>.005;
  if(!moved&&!rigAffected(context,[a,b]))continue;
  // Current obstruction receipt extends one full vehicle margin beyond
  // the affected support cells; never assert a moved far tail is safe.
  if(moved&&!rigAffected(context,[a,b]))return unknown();
  const p=context.toNative.point(b.center),heading=nativeHeading(context,b.heading);
  if(context.obstructed(p,heading,b.body))return unknown();
  const water=context.waterNext?.sampleHeight(p.x,p.z);if(water!==undefined&&water>p.y-b.body.cogHeightM+.15)return unknown();
  if(!a.wheels.length)continue; // real tractor component; main pose support already checked
  let contacts=0;
  for(let j=0;j<a.wheels.length;j++){
   const u=a.wheels[j]!,v=b.wheels[j]!;
   if(u.recorded&&Math.abs(u.travel+.26)<1e-8)continue; // actual physics no-contact/droop sentinel
   const p0=context.toNative.point(u.start),p1=context.toNative.point(v.start),up0=context.toNative.direction(u.up),up1=context.toNative.direction(v.up);
   if(up0.y<.25||up1.y<.25)return unknown();
   const down=(q:Vec3)=>({x:-q.x,y:-q.y,z:-q.z});
   const h0=context.old.ray(p0,down(up0),u.restM+.26),h1=context.next.ray(p1,down(up1),v.restM+.26);
   if(!h0||!h1||h0.normal.x*up0.x+h0.normal.y*up0.y+h0.normal.z*up0.z<.25||h1.normal.x*up1.x+h1.normal.y*up1.y+h1.normal.z*up1.z<.25)return unknown();
   const oldTravel=u.restM-h0.distance,newTravel=v.restM-h1.distance;
   if(Math.abs(oldTravel)>.27||Math.abs(newTravel)>.27||u.recorded&&Math.abs(Math.min(.26,oldTravel)-u.travel)>.035)return unknown();
   contacts++;
  }
  if(!contacts)return unknown();
 }
}
export function migrateTankHillReceiptPose(context:Context,position:Vec3,pose:Pose,actor?:WorldGroundActor):boolean{
 const old=tankHillRigUnits(position,pose);if(!old.length)return migrateTankHillServicePose(context,position,pose,actor);
 const truck=visibleTruck(pose);
 if(!affected(context,position)&&!(truck&&affected(context,truck))&&!rigAffected(context,old))return false;
 const detached=structuredClone(pose),p={...position},a=actor&&structuredClone(actor);
 const moved=migrateTankHillServicePose(context,p,detached,a),next=tankHillRigUnits(p,detached);
 verifyRigSupport(context,old,next);if(!moved)return false;
 const owns=(pose as Pose&{position?:Vec3}).position===position;
 Object.assign(pose,detached);Object.assign(position,p);if(owns)(pose as Pose&{position:Vec3}).position=position;
 if(actor&&a){actor.laneOffsetM=a.laneOffsetM;if(a.laneLimitsM)actor.laneLimitsM=a.laneLimitsM;else delete actor.laneLimitsM;}
 return true;
}

/** A moved off-road pose may project onto a different physical station of
 * the corrected road. Keep the validated race distance/checkpoints unchanged,
 * and only adapt its current physical hint when the prior joined projection
 * is proven by the old installed route rows. Unknown mismatch is not a snap. */
export function tankHillPhysicalProgress(route:WorldRoute,context:Context,old:Vec3,next:Vec3,progressM:number):number{
 const part=route.sectionAt(progressM);if(part.route!==context.native)throw Error('Historical Tank Hill progress does not match the verified native source');
 const corrected=route.project(next.x,next.z,progressM,100);
 if(Math.abs(corrected.chainage-progressM)<=3)return progressM;
 const hint=progressM-part.offsetM,rows=context.joinedRows;
 if(hint-100<rows[0]!.s||hint+100>rows.at(-1)!.s)throw Error('Historical Tank Hill physical progress is outside the verified prior route rows');
 const prior=previousRoad(rows,old,hint,100);
 if(!prior||Math.abs(prior.s-hint)>3||Math.abs(corrected.chainage-progressM)>=95)throw Error('Historical Tank Hill physical progress does not match either verified source station');
 return corrected.chainage;
}

/** Call exactly once from the coordinated source-aware geometry dispatcher,
 * after its preceding local fixes. These helpers do not retag files. */
type Surroundings=import('../race/surroundings').Surroundings;
function* surroundingAnchors(s:Surroundings|undefined):Generator<Vec3>{
 if(!s)return;for(const q of s.cargo??[])yield q;for(const q of s.walls)yield q;for(const [,q] of s.props)yield q.at;
}
/** Legacy unpositioned falls cannot be matched by world coordinate after
 * a tile's tree list changes. Positioned falls use the existing verified
 * source-place matching in the tree restore code, not a bare index. */
const unresolvedFalls=(s:Surroundings|undefined)=>!!s&&[...s.trees,...s.land].some(([id,,f])=>/hwy1-hope-cache-creek-05[45](?:$|[:/])/.test(id)&&(!Number.isFinite(f.atX)||!Number.isFinite(f.atZ)));
type Snapshot=import('../storage/save').GameSnapshot<VehicleState>;
type SaveItem=Omit<Snapshot,'recovery'>;
function* itemAbsoluteAnchors(item:SaveItem):Generator<Vec3>{
 yield* surroundingAnchors(item.campaign.surroundings);
 const actors=item.campaign.worldActors;if(actors?.strip)yield actors.strip;
 for(const actor of actors?.ground??[])if(actor.incident?.anchor)yield actor.incident.anchor;
}
function* frameAbsoluteAnchors(frame:import('../race/replay').ReplayFrame):Generator<Vec3>{
 yield* surroundingAnchors(frame.surroundings);for(const q of frame.cargo??[])yield q;if(frame.strip)yield frame.strip;
}
function verifyItemAbsolutes(context:Context,item:SaveItem){
 if(unresolvedFalls(item.campaign.surroundings)||[...itemAbsoluteAnchors(item)].some(p=>affected(context,p)))throw Error('Historical Tank Hill absolute incident/debris surroundings have no verified continuing support; the original save is retained');
}
function verifyFrameAbsolutes(context:Context,frame:import('../race/replay').ReplayFrame){
 if(unresolvedFalls(frame.surroundings)||[...frameAbsoluteAnchors(frame)].some(p=>affected(context,p)))throw Error('Historical Tank Hill absolute debris/strip replay anchors have no verified continuing support; the original recording is retained');
}
export interface TankHillSaveSelection {readonly primary:boolean;readonly recovery:boolean}
const both:TankHillSaveSelection={primary:true,recovery:true};
/** Mutates an already-detached source item. The outer geometry dispatcher
 * selects each original identity before any earlier migration/retag. */
export function migrateTankHillSavedItem(route:WorldRoute,context:Context,item:SaveItem):number{
 verifyItemAbsolutes(context,item);
 let moved=0;const prior={...item.vehicle.position};
 if(migrateTankHillReceiptPose(context,item.vehicle.position,item.vehicle)){
  if(Math.hypot(prior.x-item.vehicle.position.x,prior.y-item.vehicle.position.y,prior.z-item.vehicle.position.z)>.005){
   item.campaign.progressM=tankHillPhysicalProgress(route,context,prior,item.vehicle.position,item.campaign.progressM);
   item.globalPosition=route.frame.toGlobal(item.vehicle.position);
  }moved++;
 }
 for(const rival of item.campaign.rivals)if(migrateTankHillReceiptPose(context,rival.vehicle.position,rival.vehicle))moved++;
 for(const actor of item.campaign.worldActors?.ground??[])if(migrateTankHillReceiptPose(context,actor.vehicle.position,actor.vehicle,actor))moved++;
 return moved;
}
export function migrateTankHillSavedPoses(route:WorldRoute,context:Context,save:Snapshot,selection=both):number{
 const detached=structuredClone(save);let moved=0;
 if(selection.primary)moved+=migrateTankHillSavedItem(route,context,detached);
 if(selection.recovery&&detached.recovery)moved+=migrateTankHillSavedItem(route,context,detached.recovery);
 // Only commit after every selected player/recovery/actor support is established.
 if(moved)Object.assign(save,detached);return moved;
}
export function migrateTankHillReplayPoses(context:Context,replay:import('../race/replay').ReplayData):number{
 type Car=import('../race/replay').ReplayVehicle;
 const changed:Array<readonly [Car,Car]>=[];
 for(const frame of replay.frames)verifyFrameAbsolutes(context,frame);
 // Ground vehicles and their attached poses only. Aircraft, race time,
 // progress, event IDs and world weather retain their original recording.
 // Copy only geographically affected vehicles, not an entire long replay.
 for(const frame of replay.frames)for(const car of frame.vehicles){
  const truck=visibleTruck(car);
  if(!affected(context,car)&&!(truck&&affected(context,truck))&&!rigAffected(context,tankHillRigUnits(car,car)))continue;
  const copy=structuredClone(car);
  if(migrateTankHillReceiptPose(context,copy,copy))changed.push([car,copy]);
 }
 for(const [car,copy] of changed)Object.assign(car,copy);
 return changed.length;
}

const contexts=new WeakMap<WorldRoute,Context|null>(),preparing=new WeakMap<WorldRoute,Promise<Context>>();
let activeBits:string|undefined;
function relevant(route:WorldRoute,positions:Iterable<Vec3>):boolean{
 const native=section(route);if(!native||native.id!==TANK_HILL.routeId||!native.data.tankHillModel)return false;
 const [x0,x1,z0,z1]=TANK_HILL_RECEIPT_BOUNDS,transform=route.frame.transformTo(native.frame),{cell,nx,nz,bits}=TANK_HILL_RECEIPT_ACTIVE;
 for(const position of positions){const p=transform.point(position),radius=(position as Vec3&{footprintRadiusM?:number}).footprintRadiusM??0;
  if(!Number.isFinite(p.x+p.z+radius)||p.x+radius<x0||p.x-radius>=x1||p.z+radius<z0||p.z-radius>=z1)continue;
  const ax=Math.max(0,Math.floor((p.x-radius-x0)/cell)),bx=Math.min(nx-1,Math.floor((p.x+radius-x0)/cell)),az=Math.max(0,Math.floor((p.z-radius-z0)/cell)),bz=Math.min(nz-1,Math.floor((p.z+radius-z0)/cell));
  for(let x=ax;x<=bx;x++)for(let z=az;z<=bz;z++){const i=z*nx+x;if((activeBits??=atob(bits)).charCodeAt(i>>3)&(1<<(i&7)))return true;}
 }
 return false;
}
/** The historical receipts are a standalone dynamic chunk. Normal gameplay,
 * current saves and historical files elsewhere load neither its encoded
 * strings nor its decoded meshes. This asynchronous gate is called before
 * the source-aware synchronous version dispatcher. */
export async function prepareTankHillContextFor(route:WorldRoute,positions:Iterable<Vec3>):Promise<Context|undefined>{
 const prior=contexts.get(route);if(prior!==undefined)return prior??undefined;
 if(!relevant(route,positions))return;
 let task=preparing.get(route);
 if(!task){
  task=(async()=>{
   const [{TANK_HILL_OLD_RECEIPT,TANK_HILL_NEW_RECEIPT},{TANK_HILL_OBSTACLE_RECEIPTS:supplement}]=await Promise.all([import('./generated/tank-hill-receipts'),import('./generated/tank-hill-obstacle-receipts')]);
   const old=decodeTankHillReceipt(TANK_HILL_OLD_RECEIPT),next=decodeTankHillReceipt(TANK_HILL_NEW_RECEIPT);
   if(supplement.oldRawSha256!==TANK_HILL_NEW_RECEIPT.metadata.fullReceipt.oldFullObstructionSha256||supplement.newRawSha256!==TANK_HILL_NEW_RECEIPT.metadata.fullReceipt.newFullObstructionSha256||supplement.routeId!==next.routeId||supplement.routeSha256!==next.routeSha256||JSON.stringify(supplement.origin)!==JSON.stringify(next.origin)||JSON.stringify(supplement.bounds)!==JSON.stringify(next.bounds))throw Error('Historical Tank Hill obstruction source does not match verified terrain');
   const context=tankHillContext(route,{...old,structure:decodeTankHillSurface(supplement.oldStructure,supplement.offset)},{...next,
    structure:decodeTankHillSurface(supplement.newStructure,supplement.offset),obstacles:decodeTankHillSurface(supplement.obstacles,supplement.offset),water:decodeTankHillSurface(supplement.water,supplement.offset),solids:decodeTankHillSolids(supplement.solids)});
   if(!context)throw Error('Historical Tank Hill geometry does not match the verified native source');
   contexts.set(route,context);return context;
  })();preparing.set(route,task);void task.finally(()=>preparing.delete(route)).catch(()=>undefined);
 }
 return await task;
}
export function tankHillContextFor(route:WorldRoute,positions:Iterable<Vec3>):Context|undefined{
 const context=contexts.get(route);if(context)return context;
 if(relevant(route,positions))throw Error('Historical Tank Hill support must be verified before migration');
}
function* posePositions(position:Vec3,pose:Pose){yield position;const truck=visibleTruck(pose);if(truck)yield truck;for(const u of tankHillRigUnits(position,pose)){yield {...u.center,footprintRadiusM:rigRadius(u)};for(const w of u.wheels)yield w.contact;}}
function* itemPositions(item:SaveItem){yield* posePositions(item.vehicle.position,item.vehicle);for(const rival of item.campaign.rivals)yield* posePositions(rival.vehicle.position,rival.vehicle);for(const actor of item.campaign.worldActors?.ground??[])yield* posePositions(actor.vehicle.position,actor.vehicle);yield* itemAbsoluteAnchors(item);}
function* savePositions(save:Snapshot,selection=both){if(selection.primary)yield* itemPositions(save);if(selection.recovery&&save.recovery)yield* itemPositions(save.recovery);}
function* replayPositions(replay:import('../race/replay').ReplayData){for(const frame of replay.frames){for(const car of frame.vehicles)yield* posePositions(car,car);yield* frameAbsoluteAnchors(frame);}}
export type TankHillSourceState='prior'|'corrected'|'unknown';
export type TankHillSourceClassifier=(version:number|undefined,revision:string|undefined,originalRouteHash:string,marker?:string)=>TankHillSourceState;
/** Freeze source provenance before any prior-stage movement. This helper
 * accepts a branch-specific exact identity classifier, never assumes a
 * numeric geometry version identifies own and combined source histories. */
export function selectTankHillSaveStage(route:WorldRoute,save:Snapshot,classify:TankHillSourceClassifier):TankHillSaveSelection{
 const select=(item:SaveItem|undefined,label:string)=>{
  if(!item)return false;
  const legacy=!!section(route)?.data.tankHillModel&&unresolvedFalls(item.campaign.surroundings);
  if(!legacy&&!relevant(route,itemPositions(item)))return false;
  const source=classify(item.canyonVersion,item.sourceRevision,item.routeHash,item.tankHillSupportSha256);
  if(source==='unknown')throw Error(`Historical Tank Hill geometry for the ${label} could not be identified safely. The original save is retained; use its original clean source revision.`);
  if(source==='prior'&&(legacy||relevant(route,itemAbsoluteAnchors(item))))throw Error('Historical Tank Hill absolute incident/debris surroundings have no verified continuing support; the original save is retained');
  return source==='prior';
 };
 return {primary:select(save,'player'),recovery:select(save.recovery,'recovery')};
}
export function selectTankHillReplayStage(route:WorldRoute,replay:import('../race/replay').ReplayData,classify:TankHillSourceClassifier):boolean{
 const legacy=!!section(route)?.data.tankHillModel&&replay.frames.some(f=>unresolvedFalls(f.surroundings));
 if(!legacy&&!relevant(route,replayPositions(replay)))return false;
 const source=classify(replay.canyonVersion,replay.sourceRevision,replay.routeHash,replay.tankHillSupportSha256);
 if(source==='unknown')throw Error('Historical Tank Hill replay geometry could not be identified safely. The original recording is retained; use its original clean source revision.');
 if(source==='prior'&&(legacy||replay.frames.some(f=>relevant(route,frameAbsoluteAnchors(f)))))throw Error('Historical Tank Hill absolute debris/strip replay anchors have no verified continuing support; the original recording is retained');
 return source==='prior';
}
/** An older generic alignment may move an unselected original pose into
 * this source-specific mask. Without a preselected exact source and loaded
 * receipts, reject before any version retag or mutation is committed. */
export function assertTankHillSaveStageCoverage(route:WorldRoute,save:Snapshot,selection:TankHillSaveSelection,currentVersion:number){
 const check=(item:SaveItem|undefined,selected:boolean)=>{if(item&&!selected&&item.canyonVersion!==currentVersion&&relevant(route,itemPositions(item)))throw Error('Earlier geometry migration entered Tank Hill without verified original support; the original save is retained');};
 check(save,selection.primary);check(save.recovery,selection.recovery);
}
export function assertTankHillReplayStageCoverage(route:WorldRoute,replay:import('../race/replay').ReplayData,selected:boolean){
 if(!selected&&relevant(route,replayPositions(replay)))throw Error('Earlier geometry migration entered Tank Hill without verified original support; the original recording is retained');
}
export async function prepareTankHillSaveStage(route:WorldRoute,save:Snapshot,selection=both){await prepareTankHillContextFor(route,savePositions(save,selection));}
export async function prepareTankHillReplayStage(route:WorldRoute,replay:import('../race/replay').ReplayData){await prepareTankHillContextFor(route,replayPositions(replay));}
export function migrateTankHillSaveStage(route:WorldRoute,save:Snapshot,selection=both):number{
 const context=tankHillContextFor(route,savePositions(save,selection));return context?migrateTankHillSavedPoses(route,context,save,selection):0;
}
/** For the already-detached whole dispatcher transaction only. */
export function migrateTankHillDetachedSaveStage(route:WorldRoute,save:Snapshot,selection:TankHillSaveSelection):number{
 const context=tankHillContextFor(route,savePositions(save,selection));if(!context)return 0;let moved=0;
 if(selection.primary)moved+=migrateTankHillSavedItem(route,context,save);
 if(selection.recovery&&save.recovery)moved+=migrateTankHillSavedItem(route,context,save.recovery);
 return moved;
}
export function migrateTankHillReplayStage(route:WorldRoute,replay:import('../race/replay').ReplayData):number{
 const context=tankHillContextFor(route,replayPositions(replay));return context?migrateTankHillReplayPoses(context,replay):0;
}
