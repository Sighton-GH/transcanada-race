import {WHEEL_IDS,type DamageState,type WheelId} from './types';
/** The public wheel health includes tyre failure. Keep metal damage separately
 * so a spike cannot tear a bumper off, dent a door or break an axle. */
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
  return WHEEL_IDS.includes(id)&&d.wheels[id]===1&&typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1;
 });
}
export function rim(d:DamageState,id:WheelId){return d.flats?.[id]??d.wheels[id]}
