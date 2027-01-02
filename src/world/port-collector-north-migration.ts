/** Geometry v14→v15: the Mary Hill Bypass must clear the full adjacent
 * collector deck. Horizontal pavement coordinates and widths are unchanged. */
import {PORT_NORTH_V14_ROWS} from './generated/port-collector-north-v14';
import {groupIndex,type LinkPlan,type LinkRow} from './road-links';
import {portV15Groups,portV15Main} from './port-lanes-v15-history';
import {crossSection} from './carriageway';
import {westboundAt} from './westbound';
import {ROAD_SURFACE_RISE_M} from './road-surface';
import {HOPE_ROUTE_ID} from './highway-lanes';
import type {WorldRoute} from './route';
import type {Vec3} from './geodesy';
import type {VehicleState} from '../vehicles/types';
type Pose={service?:VehicleState['service'];presentation?:{service:VehicleState['service']}};
const FIRST=43500,LAST=44600,GROUP='44-45279';
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const indices=new WeakMap<LinkPlan,Map<LinkRow,number>>();
function rowIndex(plan:LinkPlan,row:LinkRow){
 let map=indices.get(plan);if(!map){map=new Map(plan.rows.map((r,i)=>[r,i]));indices.set(plan,map);}
 return map.get(row);
}
export function migratePortNorthCollectorPose(route:WorldRoute,progress:number,position:Vec3,pose:Pose,radius=85):boolean{
 const section=route.sectionAt(progress),r=section.route,hint=progress-section.offsetM;
 if(r.id!==HOPE_ROUTE_ID||hint<FIRST-radius||hint>LAST+radius)return false;
 const local=route.frame.transformTo(r.frame).point(position),group=portV15Groups(r).find(g=>g.spec.id===GROUP);
 if(!group)return false;
 let best=Infinity,dy=0;
 // Main lanes and unmoved neighboring links are competing old surfaces
 // too: this protects vehicles on the through road or at a junction.
 const project=r.project(local.x,local.z,hint,radius),s=project.chainage,main=portV15Main(s),source=r.sample(s);
 for(const [i,p] of [source,westboundAt(r,s)].entries()){
  if(!p)continue;const d=main?(i===0?project.lateral:main[2]-project.lateral):((local.x-p.x)*Math.cos(p.heading)-(local.z-p.z)*Math.sin(p.heading))*(i===0?1:-1),c=crossSection(main?.[i]??p.width),above=local.y-(main?source.y+(i===0?0:main[3]):p.y)-ROAD_SURFACE_RISE_M;
  if(d>=c.pavedLeftM-.05&&d<=c.pavedRightM+.05&&above>=-.35&&above<=3.5)best=Math.min(best,Math.abs(above-.8)+Math.abs(d)*.01);
 }
 for(const hit of groupIndex(group).at(local.x,local.z,.05)){
  const {plan,row,o}=hit;if(row.s<hint-radius||row.s>hint+radius)continue;
  const old=PORT_NORTH_V14_ROWS[plan.spec.id],i=rowIndex(plan,row);
  let oldY=hit.y;
  if(old&&i!==undefined&&old.length===plan.rows.length&&i<plan.rows.length-1){
   const a=row,b=plan.rows[i+1]!,aa=old[i]!,bb=old[i+1]!;
   if(Math.abs(a.u-aa[0])>.001||Math.abs(b.u-bb[0])>.001)continue;
   // Same cross-section interpolation as LinkIndex, including skew.
   const da=(local.x-a.x)*-a.nz+(local.z-a.z)*a.nx,db=(local.x-b.x)*-b.nz+(local.z-b.z)*b.nx,t=Math.max(0,Math.min(1,da/Math.max(1e-6,da-db)));
   oldY=mix(aa[1],bb[1],t)+mix(aa[2],bb[2],t)*o;
  }
  const above=local.y-oldY;if(above<-.35||above>3.5)continue;
  const score=Math.abs(above-.8)+Math.abs(o)*.01;
  if(score<best){best=score;dy=hit.y-oldY;}
 }
 if(!Number.isFinite(best)||Math.abs(dy)<.005)return false;
 const moved=r.frame.transformTo(route.frame).point({...local,y:local.y+dy}),delta={x:moved.x-position.x,y:moved.y-position.y,z:moved.z-position.z};
 position.x=moved.x;position.y=moved.y;position.z=moved.z;
 const truck=(pose.service??pose.presentation?.service)?.truck;
 if(truck){truck.x+=delta.x;truck.y+=delta.y;truck.z+=delta.z;}
 return true;
}
