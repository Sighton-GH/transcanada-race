import type {WorldRoute} from '../world/route';
import {trafficRoad} from './far-traffic';
export function rigLimit(bend:number,gradeChange:number,length:number,grip:number){
 const side=Math.min(2.15,Math.max(.6,grip*2.3));
 return Math.min(Math.sqrt(side/Math.max(.00001,bend)),Math.sqrt(2.6*length/Math.max(.001,gradeChange)));
}
export function haulLimit(route:WorldRoute,s:number,dir:1|-1,length:number,grip:number){
 const a=trafficRoad(route,Math.max(0,s-length),dir),b=trafficRoad(route,Math.min(route.length,s+length),dir);
 const diff=b.heading-a.heading;
 return rigLimit(Math.abs(Math.atan2(Math.sin(diff),Math.cos(diff)))/(2*length),Math.abs(a.grade-b.grade),2*length,grip);
}
export function trailerMargin(steer:number,base:number,length:number){
 return Math.min(.68,Math.abs(Math.tan(steer)/base)*length*length/8);
}

/** Time to pass a long vehicle's tail plus the closing car's stopping reserve. */
export function mergeClearance(relativeSpeed:number,halfLength:number,grip:number){
 const closing=Math.max(0,relativeSpeed);
 return halfLength+6+closing*2.4+closing*closing/(2*6*Math.max(.2,grip));
}

import {segments,type Segment} from '../vehicles/traffic-rigs';
import type {VehicleDefinition,VehicleState} from '../vehicles/types';

/** Lane limits already include half a straight vehicle's width. Only add
 * the extra reach at each coupling and bumper, in the local road frame. */
const sweptParts:Segment[]=[];
export function sweptLane(route:WorldRoute,s:number,dir:1|-1,def:VehicleDefinition,state:VehicleState,
    wanted:number,bounds:readonly [number,number],out={aim:0,outside:0,shortfall:0}){
 const here=trafficRoad(route,s,dir),p=state.position;
 const lateral=(p.x-here.x)*Math.cos(here.heading)-(p.z-here.z)*Math.sin(here.heading);
 const c=Math.cos(state.heading),sn=Math.sin(state.heading);
 const left=Math.min(...bounds),right=Math.max(...bounds);
 let min=0,max=0;
 for(const part of segments(def,state.steeringAngleRad,state.hitches,sweptParts,state.trailerPoses)){
  for(let sign=-1;sign<=1;sign+=2){
   const span=sign*part.length/2;
   const x=part.x+span*Math.sin(part.angle),z=part.z+span*Math.cos(part.angle);
   const at=trafficRoad(route,Math.min(route.length,Math.max(0,s+dir*z)),dir);
   const centre=(p.x+c*x+sn*z-at.x)*Math.cos(at.heading)-(p.z-sn*x+c*z-at.z)*Math.sin(at.heading);
   const extra=(Math.abs(Math.cos(state.heading+part.angle-at.heading))-1)*def.widthM*.5;
   min=Math.min(min,centre-lateral-extra);
   max=Math.max(max,centre-lateral+extra);
  }
 }
 const low=left-min,high=right-max;
 const aim=low>high?(low+high)/2:Math.min(high,Math.max(low,wanted));
 const outside=Math.max(0,low-lateral,lateral-high);
 out.aim=Math.min(right,Math.max(left,aim));out.outside=outside;out.shortfall=Math.max(0,low-high);
 return out;
}
