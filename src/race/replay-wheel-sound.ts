import {wheelSlip} from '../audio/road';
import {WHEEL_IDS,type VehicleState} from '../vehicles/types';

/** Grounded wheel mask and audible slip at each wheel, in 1e-4 radians.
 * The tyre mixer saturates at .45, so higher values carry no sound information. */
export type ReplayWheelSound=[mask:number,frontLeft:number,frontRight:number,rearLeft:number,rearRight:number];
const AUDIBLE_SLIP_MAX=4500;
const SLOTS=[1,2,3,4] as const;
export function captureWheelSound(wheels:VehicleState['wheels']):ReplayWheelSound{
 const result:ReplayWheelSound=[0,0,0,0,0];
 WHEEL_IDS.forEach((key,i)=>{
  const wheel=wheels[key];
  if(wheel.grounded){result[0]|=1<<i;result[SLOTS[i]]=Math.round(Math.min(.45,wheelSlip(wheel))*10000);}
 });
 return result;
}
export function validReplayWheelSound(value:unknown):value is ReplayWheelSound|undefined{
 if(value===undefined)return true;
 if(!Array.isArray(value)||value.length!==5||!Number.isInteger(value[0])||value[0]<0||value[0]>15)return false;
 return SLOTS.every((slot,i)=>Number.isInteger(value[slot])&&value[slot]>=0&&value[slot]<=AUDIBLE_SLIP_MAX&&((value[0]&(1<<i))!==0||value[slot]===0));
}
/** Restore presentation contact only, not authoritative suspension or physics.
 * Setting slip angle to the audible magnitude and ratio to zero reconstructs
 * wheelSlip() without pretending that its two independent physical inputs are known. */
export function restoreWheelSound(wheels:VehicleState['wheels'],sound:ReplayWheelSound|undefined){
 if(!sound)return;
 WHEEL_IDS.forEach((key,i)=>{
  const wheel=wheels[key];wheel.grounded=!!(sound[0]&(1<<i));wheel.slipAngleRad=sound[SLOTS[i]]/10000;wheel.slipRatio=0;
 });
}
/** Contact changes are discrete. Interpolate slip only while a wheel remains
 * grounded across both samples, not through an airborne interval. */
export function sampleWheelSound(a:ReplayWheelSound|undefined,b:ReplayWheelSound|undefined,t:number){
 if(!a||!b)return;
 SLOTS.forEach((slot,i)=>{if((a[0]&b[0]&(1<<i))!==0)a[slot]=a[slot]*(1-t)+b[slot]*t;});
}
