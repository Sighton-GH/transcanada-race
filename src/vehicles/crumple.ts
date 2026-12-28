import type {VehicleDefinition,VehicleState} from './types';
export type Zone='front'|'rear'|'left'|'right';
export interface Collapse {front:number;rear:number;left:number;right:number;coolant:number;airbagS?:number}
export function travel(def:VehicleDefinition,zone:Zone){
 const truck=def.massKg>3500;
 return zone==='front'?Math.min(truck?.55:.88,def.lengthM*.17):zone==='rear'?Math.min(.65,def.lengthM*.13):Math.min(.24,def.widthM*.105);
}
export function absorb(state:VehicleState,def:VehicleDefinition,side:Zone,dv:number,dt:number,mode:'a'|'b'){
 if(dv<1.8||def.bodyStyle==='motorcycle')return 0;
 const z:Collapse=state.collapse??={front:0,rear:0,left:0,right:0,coolant:1};
 const limit=travel(def,side),left=limit-z[side];
 if(left<=0)return 0;
 const force=def.massKg*(mode==='a'?44+195*z[side]/limit+6*dv:side==='front'?155:side==='rear'?185:230);
 const residual=Math.max(0,dv-force*dt/def.massKg);
 const step=Math.min(left,dt*(dv+residual)*.5);
 z[side]+=step;
 if(dv>=6&&z.airbagS===undefined)z.airbagS=state.elapsedS;
 // Do not return more normal speed than fits in the remaining stroke.
 return Math.min(residual,step/dt);
}
export function leak(state:VehicleState,dt:number){
 const z=state.collapse;
 if(!z)return;
 const rate=Math.max(0,z.front-.18)*.084;
 z.coolant=Math.max(0,z.coolant-dt*rate);
 if(z.coolant<.25)state.temperatureC+=dt*(.25-z.coolant)*12;
}
export function validCollapse(z?:Collapse){
 if(z===undefined)return true;
 return !!z&&[z.left,z.right,z.front,z.rear,z.coolant].every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&
 (z.airbagS===undefined||Number.isFinite(z.airbagS)&&z.airbagS>=0);
}

/** Fraction of wheel travel obstructed by the wing. Side damage affects only the struck wheel. */
export function archLoad(z:Collapse,left:boolean,mode:'a'|'b'){
 const side=left?z.left:z.right;
 return Math.min(1,Math.max(0,(z.front-.31)/.29)+(mode==='b'?Math.max(0,side-.06)*6:0));
}
export function scrubForce(load:number,speed:number,capacity:number){
 return -Math.tanh(speed*.85)*capacity*.68*load;
}
