import {WHEEL_IDS,type DamageState,type VehicleState,type WheelId} from './types';
import {getVehicleDefinition} from './definitions';
/** The public wheel health includes tyre failure. Keep metal damage separately
 * so a spike cannot tear a bumper off, dent a door or break an axle. A tyre is
 * as flat as `wheels` says: all of it at first, less while a repair goes on. */
export function puncture(d:DamageState,id:WheelId){
 const flats=d.flats??={};
 flats[id]??=d.wheels[id];
 d.wheels[id]=1;
}
export function validFlats(d:DamageState){
 const f=d.flats;
 if(f===undefined)return true;
 if(!f||typeof f!=='object'||Array.isArray(f))return false;
 return Object.keys(f).every(k=>{
  const id=k as WheelId,value=f[id];
  return WHEEL_IDS.includes(id)&&typeof value==='number'&&Number.isFinite(value)&&value>=0&&d.wheels[id]>=value&&d.wheels[id]<=1;
 });
}
export function rim(d:DamageState,id:WheelId){return d.flats?.[id]??d.wheels[id]}
/** A wheel that came off lies somewhere: its pose is kept beside the damage (src/app/physics-world.ts, moveFragments). */
export function wheelOff({damage:{loose:a},definitionId}:Readonly<Pick<VehicleState,'damage'|'definitionId'>>,id:WheelId):boolean{
 if(!a)return false;
 const i=WHEEL_IDS.indexOf(id),k=(getVehicleDefinition(definitionId).bodyStyle==='motorcycle'?i&2:i)*7;
 return Math.hypot(a[k+3]!,a[k+4]!,a[k+5]!,a[k+6]!)>.5;
}
