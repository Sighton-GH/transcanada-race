import {puncture} from "../vehicles/puncture";
export interface Strip {
 station:number; offset:number; x:number;y:number;z:number;heading:number;expires:number;
}
export function reinforcement(heat:number){
 return heat>=95?'police-armoured':heat>=85?'police-swat':heat>=75?'police-van':undefined;
}
export function stripMask(offset:number,track:number){
 return (Math.abs(offset-track*.5)<1.35?1:0)|(Math.abs(offset+track*.5)<1.35?2:0);
}

import type {VehicleState} from '../vehicles';
import {getVehicleDefinition} from '../vehicles';
/** Sweep each contact patch through the strip plane. Resolve front and rear
 * separately so a change of heading can spare the trailing axle. */
export function crossStrip(strip:Strip,v:VehicleState,dt:number){
 const dx=v.position.x-strip.x,dz=v.position.z-strip.z;
 if(Math.abs(dx)>22||Math.abs(dz)>22||Math.abs(v.position.y-strip.y)>3)return;
 const def=getVehicleDefinition(v.definitionId),c=Math.cos(strip.heading),s=Math.sin(strip.heading);
 const angle=v.heading-strip.heading,u=Math.cos(angle),r=Math.sin(angle);
 const along=dx*s+dz*c,side=dx*c-dz*s;
 const travel=(v.speedMps*u-v.lateralSpeedMps*r)*dt;
 for(let i=0;i<4;i++){
  const x=(i%2?1:-1)*def.trackM/2,z=(i<2?1-def.frontWeightFraction:-def.frontWeightFraction)*def.wheelbaseM;
  const gap=along+z*u-x*r;
  if(Math.abs(gap-travel*.5)>.22+Math.abs(travel)*.5||Math.abs(side+x*u+z*r)>1.35)continue;
  const id=i===0?'frontLeft':i===1?'frontRight':i===2?'rearLeft':'rearRight';
  if(v.wheels[id].grounded)puncture(v.damage,id);
 }
}

export function responseLane(rank:number,count:number){
 return count<2?-1:rank%Math.max(1,count-1);
}
