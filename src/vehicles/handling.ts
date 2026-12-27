import {trials} from '../trials/pack-2';
export const tuned=trials.handling==='a'||trials.handling==='c';
export function launchFactor(speed:number){
 const t=Math.min(1,Math.max(0,Math.abs(speed)/32));
 return 1+.32*(1-t*t*(3-2*t));
}
export function springScale(mass:number){
 return Math.min(1.04,Math.max(.91,1-(mass-1300)/8000));
}
export const sensitive=trials.handling==='b'||trials.handling==='c';
export function tyreScale(load:number,staticN:number){
 // Sublinear force growth under transfer. A lifted wheel still carries no force.
 return Math.max(.85,Math.min(1.1,(Math.max(.25,load/staticN))**-.105));
}

export function brakeSplit(front:number,rear:number,bias:number){
 if(front+rear<=0)return bias;
 return Math.max(.42,Math.min(.84,.85*front/(front+rear)+.15*bias));
}
/** Lean towards the outside of a corner and dip under braking. A damped
 * response prevents key taps from snapping the camera to the new angle. */
export class SeatMotion{
 roll=0; pitch=0;
 private rollRate=0;private pitchRate=0;
 reset(){this.roll=this.pitch=this.rollRate=this.pitchRate=0}
 step(mass:number,side:number,forward:number,dt:number){
  const load=Math.max(0,Math.min(1,(mass-1100)/1250));
  const omega=11-3*load;
  const bank=Math.max(-1,Math.min(1,side/10))*(2+load)*Math.PI/180;
  const dive=Math.max(-1,Math.min(1,-forward/11))*(1+.85*load)*Math.PI/180;
  let left=Math.min(.1,dt);
  while(left>0){
   const h=Math.min(.01,left);left-=h;
   this.rollRate+=h*(omega*omega*(bank-this.roll)-1.65*omega*this.rollRate);
   this.pitchRate+=h*(omega*omega*(dive-this.pitch)-1.8*omega*this.pitchRate);
   this.roll+=h*this.rollRate;this.pitch+=h*this.pitchRate;
  }
 }
}
