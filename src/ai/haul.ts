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
