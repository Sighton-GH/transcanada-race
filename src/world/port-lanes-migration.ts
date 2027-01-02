/** v15→v16: source-derived through and collector lane widths. Match a stored pose
 * on the old pavement first; preserve longitudinal residual and vehicle height. */
import {portV15Main,portV15Groups} from './port-lanes-v15-history';
import {crossSection} from './carriageway';
import {linkPlans,groupIndex,type LinkRow} from './road-links';
import {westboundAt,westboundProfile} from './westbound';
import {ROAD_SURFACE_RISE_M} from './road-surface';
import {HOPE_ROUTE_ID} from './highway-lanes';
import type {WorldRoute} from './route';
import type {Vec3,Quaternion} from './geodesy';
import type {VehicleState} from '../vehicles/types';
import type {WorldGroundActor} from '../ai/world-actors';
import {trafficRoad} from '../ai/far-traffic';
type Pose={heading:number;rotation?:Quaternion;velocity?:Vec3;angularVelocity?:Vec3;trailerPoses?:number[];service?:VehicleState['service'];presentation?:{service:VehicleState['service']}};
const clamp=(v:number,a=0,b=1)=>Math.max(a,Math.min(b,v));
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
type Extent={left:number;right:number;laneLeft:number;laneRight:number};
function extent(width:number):Extent{const p=crossSection(width);return {left:p.pavedLeftM,right:p.pavedRightM,laneLeft:p.leftEdgeM,laneRight:p.rightEdgeM};}
export function migrateLaneOffset(o:number,a:Extent,b:Extent){
 if(o<a.laneLeft)return mix(b.left,b.laneLeft,clamp((o-a.left)/Math.max(.001,a.laneLeft-a.left)));
 if(o>a.laneRight)return mix(b.laneRight,b.right,clamp((o-a.laneRight)/Math.max(.001,a.right-a.laneRight)));
 return mix(b.laneLeft,b.laneRight,clamp((o-a.laneLeft)/Math.max(.001,a.laneRight-a.laneLeft)));
}
function rowAt(a:LinkRow,b:LinkRow,t:number):LinkRow{
 const nx=mix(a.nx,b.nx,t),nz=mix(a.nz,b.nz,t),n=Math.hypot(nx,nz)||1;
 return {...a,x:mix(a.x,b.x,t),z:mix(a.z,b.z,t),y:mix(a.y,b.y,t),nx:nx/n,nz:nz/n,tilt:mix(a.tilt,b.tilt,t),left:mix(a.left,b.left,t),right:mix(a.right,b.right,t),laneLeft:mix(a.laneLeft,b.laneLeft,t),laneRight:mix(a.laneRight,b.laneRight,t),s:mix(a.s,b.s,t)};
}
function at(a:LinkRow,b:LinkRow,x:number,z:number){const da=(x-a.x)*-a.nz+(z-a.z)*a.nx,db=(x-b.x)*-b.nz+(z-b.z)*b.nx;return rowAt(a,b,clamp(da/Math.max(.000001,da-db)));}
type Hit={score:number;p:Vec3;turn:number};
export function migratePortLanesPose(route:WorldRoute,progress:number,position:Vec3,pose:Pose,actor?:WorldGroundActor,radius=85):boolean{
 const section=route.sectionAt(progress),r=section.route,hint=progress-section.offsetM;
 if(r.id!==HOPE_ROUTE_ID||hint<39800-radius||hint>49100+radius)return false;
 const local=route.frame.transformTo(r.frame).point(position),q=r.project(local.x,local.z,hint,radius),s=q.chainage,p=r.sample(s),old=portV15Main(s);
 let match:Hit|undefined;
 const accept=(score:number,p:Vec3,turn=0)=>{if(!match||score<match.score)match={score,p,turn};};
 if(old){
  const [eastWidth,westWidth,westCentre,westY]=old,w=westboundAt(r,s),wp=westboundProfile(r.id,s,p.width);
  for(const side of [1,-1] as const){
   const centre=side===1?0:westCentre,oldWidth=side===1?eastWidth:westWidth,newWidth=side===1?p.width:w?.width??westWidth;
   const o=(q.lateral-centre)*side,a=extent(oldWidth),b=extent(newWidth),above=local.y-p.y-(side===1?0:westY)-ROAD_SURFACE_RISE_M;
   if(o<a.left-.05||o>a.right+.05||above<-.35||above>3.5)continue;
   const no=migrateLaneOffset(o,a,b),newCentre=side===1?0:wp?.centreM??westCentre,dy=side===1?0:(w?.y??p.y+westY)-p.y-westY,shift=newCentre+side*no-q.lateral;
   accept(Math.abs(above-.8)+Math.abs(o)*.01,{x:local.x+Math.cos(p.heading)*shift,y:local.y+dy,z:local.z-Math.sin(p.heading)*shift});
  }
 }
 for(const g of portV15Groups(r)){
  if(g.fromM>hint+radius||g.toM<hint-radius)continue;
  const target=linkPlans(r,g.fromM,g.toM).find(n=>n.spec.id===g.spec.id);if(!target)continue;
  for(const hit of groupIndex(g).at(local.x,local.z,.05)){
   if(Math.abs(hit.row.s-hint)>radius)continue;
   const above=local.y-hit.y;if(above<-.35||above>3.5)continue;
   const i=hit.plan.rows.indexOf(hit.row),b=hit.plan.rows[i+1];if(!b)continue;
   const score=Math.abs(above-.8)+Math.abs(hit.o)*.01;
   if(match&&score>=match.score)continue;
   const a=at(hit.row,b,local.x,local.z),link=target.links.find(n=>n.spec.id===hit.plan.spec.id);if(!link)continue;
   // A source-retimed taper can finish before the old beside-highway rows.
   // Old cars on that now-transferred lane must join the adjacent through
   // lane block at the same station, rather than remain outside the pavement
   // or jump back to the new ramp endpoint. Only use source-connected,
   // same-level, eastbound archived taper rows; never catch a separated road.
   const transferred=[link.leaves,link.joins].find(end=>end?.sourceCombinedWidthM!==undefined&&end.carriageway==='with'&&(a.s-end.taperM)*(end.goreM-end.taperM)<0);
   // The frozen v15 codec stores geometry, not the beside flag. Match the
   // old row's actual edge-line anchor, normal and offset boundary instead.
   const nX=Math.cos(p.heading),nZ=-Math.sin(p.heading),anchor=(a.x-p.x)*nX+(a.z-p.z)*nZ;
   const archivedEdge=old&&transferred?(transferred.median?extent(old[0]).laneLeft:extent(old[0]).laneRight):undefined;
   const beside=archivedEdge!==undefined&&Math.abs(anchor-archivedEdge)<.35&&nX*a.nx+nZ*a.nz>.98&&Math.abs(transferred!.median?a.laneRight:a.laneLeft)<.05;
   if(transferred&&beside&&Math.abs(a.y-p.y)<.7){
    const main=crossSection(p.width),lanes= Math.max(1,Math.min(main.lanes,Math.round((a.laneRight-a.laneLeft)/main.laneWidthM))),width=lanes*main.laneWidthM;
    const dest=transferred.median?{left:main.pavedLeftM,right:main.leftEdgeM+width,laneLeft:main.leftEdgeM,laneRight:main.leftEdgeM+width}:{left:main.rightEdgeM-width,right:main.pavedRightM,laneLeft:main.rightEdgeM-width,laneRight:main.rightEdgeM};
    const d=migrateLaneOffset(hit.o,a,dest),shift=d-q.lateral,nx=Math.cos(p.heading),nz=-Math.sin(p.heading),turn=Math.atan2(nx*a.nz-nz*a.nx,nx*a.nx+nz*a.nz);
    accept(score,{x:local.x+nx*shift,y:local.y+p.y+ROAD_SURFACE_RISE_M-hit.y,z:local.z+nz*shift},turn);
    continue;
   }
   let next:LinkRow|undefined,distance=Infinity;
   for(let i=1;i<link.rows.length;i++){
    const u=link.rows[i-1]!,v=link.rows[i]!;
    if(u.s<a.s-50&&v.s<a.s-50||u.s>a.s+50&&v.s>a.s+50)continue;
    const n=at(u,v,a.x,a.z),d=Math.hypot(n.x-a.x,n.z-a.z);
    if(d<distance){distance=d;next=n;}
   }
   if(!next||distance>14)continue;
   const o=migrateLaneOffset(hit.o,a,next),residual=(local.x-a.x)*-a.nz+(local.z-a.z)*a.nx,turn=Math.atan2(next.nx*a.nz-next.nz*a.nx,next.nx*a.nx+next.nz*a.nz);
   accept(score,{x:next.x+next.nx*o-next.nz*residual,z:next.z+next.nz*o+next.nx*residual,y:local.y+next.y+next.tilt*o-hit.y},turn);
  }
 }
 if(!match)return false;const best:Hit=match,world=r.frame.transformTo(route.frame).point(best.p),dx=world.x-position.x,dy=world.y-position.y,dz=world.z-position.z,turn=best.turn;
 if(Math.hypot(dx,dy,dz)<.015&&Math.abs(turn)<.002)return false;
 const c=Math.cos(turn),d=Math.sin(turn),spin=(v:Vec3)=>({x:v.x*c+v.z*d,y:v.y,z:v.z*c-v.x*d});
 const u=Math.cos(turn/2),v=Math.sin(turn/2),rotate=(q:Quaternion):Quaternion=>({x:u*q.x+v*q.z,y:u*q.y+v*q.w,z:u*q.z-v*q.x,w:u*q.w-v*q.y});
 if(pose.velocity)pose.velocity=spin(pose.velocity);if(pose.angularVelocity)pose.angularVelocity=spin(pose.angularVelocity);if(pose.rotation)pose.rotation=rotate(pose.rotation);
 if(pose.trailerPoses)for(let k=0;k+16<pose.trailerPoses.length;k+=17)for(const i of [k+7,k+10]){const a=pose.trailerPoses,w=spin({x:a[i]!,y:a[i+1]!,z:a[i+2]!});a[i]=w.x;a[i+2]=w.z;}
 const truck=(pose.service??pose.presentation?.service)?.truck;if(truck){const w=spin({x:truck.x-position.x,y:truck.y-position.y,z:truck.z-position.z});truck.x=world.x+w.x;truck.y=world.y+w.y;truck.z=world.z+w.z;truck.heading+=turn;if(truck.rotation)truck.rotation=rotate(truck.rotation);}
 position.x=world.x;position.y=world.y;position.z=world.z;pose.heading+=turn;
 if(actor){const sample=trafficRoad(route,progress,actor.direction);actor.laneOffsetM=(position.x-sample.x)*Math.cos(sample.heading)-(position.z-sample.z)*Math.sin(sample.heading);delete actor.laneLimitsM;}
 return true;
}
