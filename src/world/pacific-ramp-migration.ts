/** Geometry v12→v13: relocate the vertically corrected Pacific Way
 * connector and its host. Their actual plan/width/heading did not change.
 * Other road surfaces and off-pavement poses are not moved. */
import {PACIFIC_V12_ROWS} from './generated/pacific-ramp-v12';
import {linkPlans} from './road-links';
import type {WorldRoute} from './route';
import type {Vec3} from './geodesy';
import type {VehicleState} from '../vehicles/types';

const SECTION='hwy1-cache-creek-kamloops-dev-v1',GROUP='367-77557';
const FIRST=76740,LAST=78374;
type Pose={service?:VehicleState['service'];presentation?:{service:VehicleState['service']}};
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
export function migratePacificRampPose(route:WorldRoute,progress:number,position:Vec3,pose:Pose,radius=85):boolean{
 const section=route.sectionAt(progress),r=section.route,hint=progress-section.offsetM;
 if(r.id!==SECTION||hint<FIRST-radius||hint>LAST+radius)return false;
 const toLocal=route.frame.transformTo(r.frame),local=toLocal.point(position);
 const group=linkPlans(r,Math.max(FIRST,hint-radius),Math.min(LAST,hint+radius)).find(p=>p.spec.id===GROUP);
 if(!group)return false;
 let best=Infinity,dy=0;
 for(const plan of group.links){
  const archived=PACIFIC_V12_ROWS[plan.spec.id];
  if(!archived||archived.length!==plan.rows.length)continue;
  for(let i=1;i<plan.rows.length;i++){
   const a=plan.rows[i-1]!,b=plan.rows[i]!,oldA=archived[i-1]!,oldB=archived[i]!;
   if(a.beside&&b.beside||Math.abs(a.u-oldA[0])>.001||Math.abs(b.u-oldB[0])>.001)continue;
   if(a.s<hint-radius&&b.s<hint-radius||a.s>hint+radius&&b.s>hint+radius)continue;
   const dx=b.x-a.x,dz=b.z-a.z,len2=dx*dx+dz*dz;
   if(len2<1e-6)continue;
   const t=((local.x-a.x)*dx+(local.z-a.z)*dz)/len2;
   if(t<0||t>1)continue;
   const nx=mix(a.nx,b.nx,t),nz=mix(a.nz,b.nz,t),n=Math.hypot(nx,nz)||1;
   const offset=((local.x-mix(a.x,b.x,t))*nx+(local.z-mix(a.z,b.z,t))*nz)/n;
   if(offset<mix(a.left,b.left,t)-.05||offset>mix(a.right,b.right,t)+.05)continue;
   const oldY=mix(oldA[1],oldB[1],t)+mix(oldA[2],oldB[2],t)*offset;
   const above=local.y-oldY;
   if(above<-.35||above>3.5)continue;
   const newY=mix(a.y,b.y,t)+mix(a.tilt,b.tilt,t)*offset;
   // A pair of overlapping old ramps shares the same level. Choose the
   // nearest plausible old road, without translating its horizontal pose.
   const score=Math.abs(above-.8)+Math.abs(offset)*.01;
   if(score<best){best=score;dy=newY-oldY;}
  }
 }
 if(!Number.isFinite(best)||Math.abs(dy)<.001)return false;
 const moved=r.frame.transformTo(route.frame).point({...local,y:local.y+dy}),delta={x:moved.x-position.x,y:moved.y-position.y,z:moved.z-position.z};
 position.x=moved.x;position.y=moved.y;position.z=moved.z;
 const truck=(pose.service??pose.presentation?.service)?.truck;
 if(truck){truck.x+=delta.x;truck.y+=delta.y;truck.z+=delta.z;}
 return true;
}
