import {districts} from '../world/styles/highway-1.ts'
import type {Region} from './land-classes';
export function habitat(region:Region,slope:number,high:number,wet:boolean){
  const mountain=region===districts.alpine||region===districts.passes||high>1400;
  const canyon=region===districts.gorge||region===districts.benches;
  const dry=region===districts.steppe||canyon;
  const inland=region===districts.lakes||region===districts.interior||region===districts.basin;
  const cover=mountain?.43:dry?(canyon?.22:.48):inland?.82:.68;
  return {sage:dry&&!wet,cover:Math.min(1,cover+(wet?.23:0))*Math.max(.08,1-slope*.84),
    size:mountain?.74:dry&&!wet?.92:inland?2.1:1.65,
    scree:slope>(mountain?.35:canyon?.45:.78)&&!wet};
}
export const groups=[[[0,0],[2,1],[-1,2]],[[0,0],[-3,1],[1,-2],[2,-2]],[[0,0],[1,1]]] as const;

// Smooth channels in section space so adjoining tiles evaluate the same field.
export function wash(x:number,z:number){
  const v=.042*x+.019*z+.68*Math.sin(.032*z)+.43*Math.sin(.018*x-.05*z);
  return Math.max(0,1-Math.abs(Math.sin(v))*5)**2;
}
export function gullyDepth(region:Region,x:number,z:number,slope:number){
  const steep=Math.min(1,Math.max(0,(slope-.15)/.42));
  const erodible=region===districts.steppe?1.2:region===districts.gorge||region===districts.benches?.72:
    region===districts.alpine||region===districts.passes?.55:.26;
  return wash(x,z)*steep*erodible;
}

// In this local frame north is +Z. North-facing gullies hold more moisture
// than exposed southern faces. Keep the field continuous at tile edges.
export function shelter(x:number,z:number,north:number,wet:boolean){
  const patch=.16*Math.sin(.039*x+.071*z)+.12*Math.cos(.12*x-.063*z);
  return Math.min(1,Math.max(0,.45+.34*north+patch+(wet?.24:0)+.18*wash(x,z)));
}
export function contourOffset(nx:number,nz:number,along:number,across:number){
  const d=Math.hypot(nx,nz);
  if(d<.05)return [along,across];
  return [(-nz*along+.48*nx*across)/d,(nx*along+.48*nz*across)/d];
}
