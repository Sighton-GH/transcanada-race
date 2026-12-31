import type {VehicleDefinition,VehicleState} from './types';
export type Zone='front'|'rear'|'left'|'right';
export interface Collapse {front:number;rear:number;left:number;right:number;coolant:number;airbagS?:number}
export function travel(def:VehicleDefinition,zone:Zone){
 const truck=def.massKg>3500;
 return zone==='front'?Math.min(truck?.55:.88,def.lengthM*.17):zone==='rear'?Math.min(.65,def.lengthM*.13):Math.min(.24,def.widthM*.105);
}
export function absorb(state:VehicleState,def:VehicleDefinition,side:Zone,dv:number,dt:number){
 if(dv<1.8||def.bodyStyle==='motorcycle')return 0;
 const z:Collapse=state.collapse??={front:0,rear:0,left:0,right:0,coolant:1};
 const limit=travel(def,side),left=limit-z[side];
 if(left<=0)return 0;
 const force=def.massKg*(side==='front'?155:side==='rear'?185:230);
 const residual=Math.max(0,dv-force*dt/def.massKg);
 const step=Math.min(left,dt*(dv+residual)*.5);
 z[side]+=step;
 if(dv>=6&&z.airbagS===undefined)z.airbagS=state.elapsedS;
 // Do not return more normal speed than fits in the remaining stroke.
 return Math.min(residual,step/dt);
}
/** A crushed nose lets the coolant out, the deeper the faster. */
export function leak(state:VehicleState,dt:number){
 const z=state.collapse;
 if(!z)return;
 z.coolant=Math.max(0,z.coolant-dt*Math.max(0,z.front-.18)*.084);
}
/** Most gas an engine without coolant takes: a quarter on the move, all of it to get going, so the car always creeps on. */
export function dryThrottle(speedMps:number){return Math.min(1,Math.max(.24,1-speedMps/22));}
/** Heat, in degrees a second, of an engine that works with little coolant or none. It never drives itself past DRY_MOST_C. */
const DRY_MOST_C=190;
export function dryHeat(coolant:number,throttle:number,temperatureC:number){
 return Math.max(0,.25-coolant)*12*throttle*Math.min(1,Math.max(0,(DRY_MOST_C-temperatureC)/40));
}
/** Watts that leave an overheated engine by the air around it while it has little to do, with or without coolant: a minute of rest or gentle driving helps. */
export function restCooling(temperatureC:number,throttle:number){return Math.max(0,temperatureC-105)*4000*(1-throttle);}
export function validCollapse(z?:Collapse){
 if(z===undefined)return true;
 return !!z&&[z.left,z.right,z.front,z.rear,z.coolant].every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&
 (z.airbagS===undefined||Number.isFinite(z.airbagS)&&z.airbagS>=0);
}

/** Fraction of wheel travel obstructed by the wing. Side damage affects only the struck wheel. */
export function archLoad(z:Collapse,left:boolean){
 const side=left?z.left:z.right;
 return Math.min(1,Math.max(0,(z.front-.42)/.4)+Math.max(0,side-.06)*3);
}
export function scrubForce(load:number,speed:number,capacity:number){
 return -Math.tanh(speed*.85)*capacity*.68*load;
}
