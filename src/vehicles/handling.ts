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

/** The longitudinal axis of the friction ellipse may differ from
 * cornering grip. Use normalized utilisation for the remaining side force. */
export function lateralReserve(side:number,longitudinal:number,used:number){
 if(longitudinal<=0)return 0;
 const ratio=Math.min(1,Math.abs(used)/longitudinal);
 return side*Math.sqrt(1-ratio*ratio);
}
/** Warm launch compound on the driven rear wheels. Fade the advantage
 * with water, steering demand, speed and a depleted hybrid reserve. */
export function launchTraction(speed:number,grip:number,steer:number,charge:number){
 const dry=Math.max(0,Math.min(1,(grip-.65)/.35));
 const straight=Math.max(0,1-Math.abs(steer)*5);
 return 1+(launchFactor(speed)-1)*dry*straight*Math.min(1,Math.max(0,charge/.12));
}
