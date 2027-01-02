/** Relocate drives saved on the v11 five-through-plus-two-collector model.
 * The highway's stationing and east axis stay put; only map-covered road
 * surfaces and their lateral lane geometry change. Off-road poses stay put. */
import {crossSection} from './carriageway';
import {westboundAt,westboundProfile} from './westbound';
import {collectorRowIn,sharedCollectorRowAt} from './road-links';
import {portV15Main,portV15Groups} from './port-lanes-v15-history';
import {HOPE_ROUTE_ID} from './highway-lanes';
import {PORT_MANN_V11,PORT_MANN_V11_ROWS,type CollectorV11,type PortMannV11Row} from './generated/port-mann-v11-geometry';
import {ROAD_SURFACE_RISE_M} from './road-surface';
import type {WorldRoute} from './route';
import type {Vec3} from './geodesy';
import type {VehicleState} from '../vehicles/types';
import type {WorldGroundActor} from '../ai/world-actors';
import {trafficRoad} from '../ai/far-traffic';

const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
function archive(s:number):PortMannV11Row|undefined{
 const {first,last,step}=PORT_MANN_V11;if(s<first||s>last)return;
 const k=(s-first)/step,i=Math.min(Math.floor(k),PORT_MANN_V11_ROWS.length-2),a=PORT_MANN_V11_ROWS[i]!,b=PORT_MANN_V11_ROWS[i+1]!,t=k-i;
 const collector=(j:4|5):CollectorV11|null=>{const x=a[j],y=b[j];return x&&y?x.map((v,k)=>mix(v,y[k]!,t)) as unknown as CollectorV11:t<.001?x:t>.999?y:null;};
 return [mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t),mix(a[3],b[3],t),collector(4),collector(5)];
}
function laneOffset(x:number,oldWidth:number,newWidth:number):number{
 const a=crossSection(oldWidth),b=crossSection(newWidth);
 // Preserve the fraction of the old lane block, or the position in its
 // corresponding shoulder. Lane counts are different, so old lane numbers
 // themselves cannot be preserved.
 if(x<a.leftEdgeM)return b.leftEdgeM+Math.max(0,Math.min(1,(x-a.pavedLeftM)/(a.leftEdgeM-a.pavedLeftM)))*(b.leftEdgeM-b.pavedLeftM)-(b.leftEdgeM-b.pavedLeftM);
 if(x>a.rightEdgeM)return b.rightEdgeM+Math.min(1,(x-a.rightEdgeM)/(a.pavedRightM-a.rightEdgeM))*(b.pavedRightM-b.rightEdgeM);
 return mix(b.leftEdgeM,b.rightEdgeM,(x-a.leftEdgeM)/(a.rightEdgeM-a.leftEdgeM));
}
type Pose={service?:VehicleState['service'];presentation?:{service:VehicleState['service']}};
export function migratePortMannPose(route:WorldRoute,progress:number,position:Vec3,pose:Pose,actor?:WorldGroundActor,projectionRadius=85):boolean{
 const section=route.sectionAt(progress),r=section.route;if(r.id!==HOPE_ROUTE_ID)return false;
 const hint=progress-section.offsetM;if(hint<PORT_MANN_V11.first-projectionRadius||hint>PORT_MANN_V11.last+projectionRadius)return false;
 const at=route.project(position.x,position.z,progress,projectionRadius),s=at.chainage-section.offsetM,old=archive(s);if(!old)return false;
 const p=r.sample(s),joined=route.sample(at.chainage),[eastWidth,oldWest,westWidth,oldWestY,oldWC,oldEC]=old,d=at.lateral,target=portV15Main(s);
 const local=(offset:number,h:number):Vec3=>({x:p.x+Math.cos(p.heading)*offset,z:p.z-Math.sin(p.heading)*offset,y:p.y+h});
 const move=r.frame.transformTo(route.frame),shift=(oldOffset:number,oldHeight:number,newOffset:number,newHeight:number)=>{
  const a=move.point(local(oldOffset,oldHeight)),b=move.point(local(newOffset,newHeight)),dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
  if(Math.hypot(dx,dy,dz)<.015)return false;
  position.x+=dx;position.y+=dy;position.z+=dz;
  const truck=(pose.service??pose.presentation?.service)?.truck;if(truck){truck.x+=dx;truck.y+=dy;truck.z+=dz;}
  if(actor){const sample=trafficRoad(route,progress,actor.direction);actor.laneOffsetM=(position.x-sample.x)*Math.cos(sample.heading)-(position.z-sample.z)*Math.sin(sample.heading);delete actor.laneLimitsM;}
  return true;
 };
 // Keep an off-road or lower road pose outside this migration. The y range
 // accommodates stored car centre-of-gravity heights and replay lean.
 const height=position.y-joined.y,above=(v:number)=>height-v>=-.7&&height-v<=4.5;
 const east=crossSection(eastWidth),west=crossSection(westWidth);
 if(d>=east.pavedLeftM-.05&&d<=east.pavedRightM+.05&&above(ROAD_SURFACE_RISE_M))
  return shift(d,0,laneOffset(d,eastWidth,target?.[0]??p.width),0);
 const w=westboundProfile(r.id,s,p.width),wAt=westboundAt(r,s);
 if(w&&wAt&&oldWest-d>=west.pavedLeftM-.05&&oldWest-d<=west.pavedRightM+.05&&above(oldWestY)){
  const offset=laneOffset(oldWest-d,westWidth,target?.[1]??w.width);
  return shift(d,oldWestY,(target?.[2]??w.centreM)-offset,target?.[3]??wAt.y-p.y);
 }
 for(const [side,c] of [[-1,oldWC],[1,oldEC]] as const){
  if(!c)continue;const [centre,y,left,right,,,tilt]=c,offset=(d-centre)*side;
  if(offset<left-.05||offset>right+.05||!above(y+offset*tilt))continue;
  const row=target?collectorRowIn(r,s,side,portV15Groups(r,14).flatMap(g=>g.links),false):sharedCollectorRowAt(r,s,side);if(!row)continue;
  const newCentre=(row.x-p.x)*Math.cos(p.heading)-(row.z-p.z)*Math.sin(p.heading);
  const newOffset=Math.max(row.left+.05,Math.min(row.right-.05,offset));
  return shift(d,y+offset*tilt,newCentre+side*newOffset,row.y-p.y+row.tilt*newOffset);
 }
 return false;
}
