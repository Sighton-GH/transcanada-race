/** Geometry v13→v14: the two directional Port Mann collectors remain
 * continuous past the restricted service connector. Relocate old poses
 * against the complete old group, not simply whichever new road is nearest. */
import {collectorV13Segments,type CollectorV13Row} from './port-collector-v13-rows';
import {crossSection} from './carriageway';
import {type LinkRow} from './road-links';
import {portV15Groups,portV15Main} from './port-lanes-v15-history';
import {westboundAt} from './westbound';
import {ROAD_SURFACE_RISE_M} from './road-surface';
import {HOPE_ROUTE_ID} from './highway-lanes';
import type {WorldRoute} from './route';
import type {Vec3,Quaternion} from './geodesy';
import type {VehicleState} from '../vehicles/types';
import type {WorldGroundActor} from '../ai/world-actors';
import {trafficRoad} from '../ai/far-traffic';

const GROUP='44-45279',FIRST=43000,LAST=48900;
const mergeIds:Readonly<Record<string,string>>={r311:'r310',r320:'r303'};
const changed=new Set(['r310','r311','r303','r320','r302','r312','r321','c565','p10','p29','p113','r305']);
type Pose={heading:number; rotation?:Quaternion; velocity?:Vec3; angularVelocity?:Vec3; trailerPoses?:number[]; service?:VehicleState['service'];presentation?:{service:VehicleState['service']}};
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
function ar(a:CollectorV13Row,b:CollectorV13Row,t:number){
 const nx=mix(a[3],b[3],t),nz=mix(a[4],b[4],t),n=Math.hypot(nx,nz)||1;
 return {x:mix(a[0],b[0],t),z:mix(a[1],b[1],t),y:mix(a[2],b[2],t),nx:nx/n,nz:nz/n,tilt:mix(a[5],b[5],t),left:mix(a[6],b[6],t),right:mix(a[7],b[7],t),laneLeft:mix(a[8],b[8],t),laneRight:mix(a[9],b[9],t),s:mix(a[10],b[10],t)};
}
type Row=ReturnType<typeof ar>;
function nr(a:LinkRow,b:LinkRow,t:number):Row{
 const nx=mix(a.nx,b.nx,t),nz=mix(a.nz,b.nz,t),n=Math.hypot(nx,nz)||1;
 return {x:mix(a.x,b.x,t),z:mix(a.z,b.z,t),y:mix(a.y,b.y,t),nx:nx/n,nz:nz/n,tilt:mix(a.tilt,b.tilt,t),left:mix(a.left,b.left,t),right:mix(a.right,b.right,t),laneLeft:mix(a.laneLeft,b.laneLeft,t),laneRight:mix(a.laneRight,b.laneRight,t),s:mix(a.s,b.s,t)};
}
function projection(x:number,z:number,ax:number,az:number,bx:number,bz:number){
 const dx=bx-ax,dz=bz-az,len=dx*dx+dz*dz;
 return len<1e-8?undefined:((x-ax)*dx+(z-az)*dz)/len;
}
function lanePosition(d:number,a:Row,b:Row){
 // Honour the lane/shoulder containing the saved pose, including an old
 // taper whose lane width was nearly zero.
 if(d<a.laneLeft)return mix(b.left,b.laneLeft,clamp((d-a.left)/Math.max(.001,a.laneLeft-a.left),0,1));
 if(d>a.laneRight)return mix(b.laneRight,b.right,clamp((d-a.laneRight)/Math.max(.001,a.right-a.laneRight),0,1));
 return mix(b.laneLeft,b.laneRight,clamp((d-a.laneLeft)/Math.max(.001,a.laneRight-a.laneLeft),0,1));
}
export function migratePortCollectorPose(route:WorldRoute,progress:number,position:Vec3,pose:Pose,actor?:WorldGroundActor,radius=85):boolean{
 const section=route.sectionAt(progress),r=section.route,hint=progress-section.offsetM;
 if(r.id!==HOPE_ROUTE_ID||hint<FIRST-radius||hint>LAST+radius)return false;
 const local=route.frame.transformTo(r.frame).point(position);
 let best=Infinity,match:{id:string;row:Row;offset:number}|undefined;
 // Main through lanes did not move. Compete on the actual old surface
 // elevation rather than on distance to a nearby overlapping ramp.
 const project=r.project(local.x,local.z,hint,radius),s=project.chainage,main=portV15Main(s),source=r.sample(s);
 for(const [i,p] of [source,westboundAt(r,s)].entries()){
  if(!p)continue;
  const offset=main?(i===0?project.lateral:main[2]-project.lateral):((local.x-p.x)*Math.cos(p.heading)-(local.z-p.z)*Math.sin(p.heading))*(i===0?1:-1),c=crossSection(main?.[i]??p.width);
  const above=local.y-(main?source.y+(i===0?0:main[3]):p.y)-ROAD_SURFACE_RISE_M;
  if(offset>=c.pavedLeftM-.05&&offset<=c.pavedRightM+.05&&above>=-.35&&above<=3.5)best=Math.min(best,Math.abs(above-.8)+Math.abs(offset)*.01);
 }
 for(const {id,a,b} of collectorV13Segments(local.x,local.z)){
  if(a[10]<hint-radius&&b[10]<hint-radius||a[10]>hint+radius&&b[10]>hint+radius)continue;
  const t=projection(local.x,local.z,a[0],a[1],b[0],b[1]);
  if(t===undefined||t<-.025||t>1.025)continue;
  const row=ar(a,b,clamp(t,0,1)),offset=(local.x-row.x)*row.nx+(local.z-row.z)*row.nz;
  if(offset<row.left-.05||offset>row.right+.05)continue;
  const above=local.y-row.y-row.tilt*offset;
  if(above<-.35||above>3.5)continue;
  const score=Math.abs(above-.8)+Math.abs(offset)*.01;
  if(score<best){best=score;match={id,row,offset};}
 }
 if(!match||!changed.has(match.id))return false;
 const old=match.row,target=mergeIds[match.id]??match.id;
 const plan=portV15Groups(r,14).find(p=>p.spec.id===GROUP)?.links.find(l=>l.spec.id===target);
 if(!plan)return false;
 let next:Row|undefined,distance=Infinity;
 for(let i=1;i<plan.rows.length;i++){
  const a=plan.rows[i-1]!,b=plan.rows[i]!;
  if(a.s<old.s-40&&b.s<old.s-40||a.s>old.s+40&&b.s>old.s+40)continue;
  const t=projection(old.x,old.z,a.x,a.z,b.x,b.z);
  if(t===undefined)continue;
  const row=nr(a,b,clamp(t,0,1)),d=Math.hypot(row.x-old.x,row.z-old.z);
  if(d<distance){distance=d;next=row;}
 }
 if(!next||distance>12)return false;
 const offset=lanePosition(match.offset,old,next),turn=Math.atan2(next.nx*old.nz-next.nz*old.nx,next.nx*old.nx+next.nz*old.nz);
 const nextPoint={x:next.x+next.nx*offset,z:next.z+next.nz*offset,y:local.y+next.y+next.tilt*offset-old.y-old.tilt*match.offset};
 // Preserve the old point's longitudinal residual, rather than snapping to
 // the sampled centreline at a shared endpoint.
 const residual=(local.x-old.x)*(-old.nz)+(local.z-old.z)*old.nx;
 nextPoint.x-=next.nz*residual;nextPoint.z+=next.nx*residual;
 const moved=r.frame.transformTo(route.frame).point(nextPoint),delta={x:moved.x-position.x,y:moved.y-position.y,z:moved.z-position.z};
 if(Math.hypot(delta.x,delta.y,delta.z)<.01&&Math.abs(turn)<.002)return false;
 position.x=moved.x;position.y=moved.y;position.z=moved.z;pose.heading+=turn;
 const c=Math.cos(turn),d=Math.sin(turn);
 const spin=(v:Vec3)=>({x:v.x*c+v.z*d,y:v.y,z:v.z*c-v.x*d});
 if(pose.velocity)pose.velocity=spin(pose.velocity);
 if(pose.angularVelocity)pose.angularVelocity=spin(pose.angularVelocity);
 if(pose.trailerPoses)for(let k=0;k+16<pose.trailerPoses.length;k+=17)for(const i of [k+7,k+10]){
  const p=pose.trailerPoses,rot=spin({x:p[i]!,y:p[i+1]!,z:p[i+2]!});p[i]=rot.x;p[i+2]=rot.z;
 }
 const u=Math.cos(turn/2),v=Math.sin(turn/2);
 const rotate=(q:Quaternion):Quaternion=>({x:u*q.x+v*q.z,y:u*q.y+v*q.w,z:u*q.z-v*q.x,w:u*q.w-v*q.y});
 if(pose.rotation)pose.rotation=rotate(pose.rotation);
 const truck=(pose.service??pose.presentation?.service)?.truck;
 if(truck){const relative=spin({x:truck.x-moved.x+delta.x,y:truck.y-moved.y+delta.y,z:truck.z-moved.z+delta.z});
  truck.x=moved.x+relative.x;truck.y=moved.y+relative.y;truck.z=moved.z+relative.z;truck.heading+=turn;if(truck.rotation)truck.rotation=rotate(truck.rotation);}
 if(actor){const sample=trafficRoad(route,progress,actor.direction);actor.laneOffsetM=(position.x-sample.x)*Math.cos(sample.heading)-(position.z-sample.z)*Math.sin(sample.heading);delete actor.laneLimitsM;}
 return true;
}
