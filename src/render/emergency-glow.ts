import {seat} from '../trials/pack-5';
/** Glow of a police vehicle's blue and red lamps: they take turns, or both stay lit with reduced motion. */
export function emergencyGlow(active:boolean,timeS:number,reducedMotion:boolean):{blue:[number,number,number];red:[number,number,number]}{
 if(seat==='b'&&active&&!reducedMotion){
  const phase=Math.sin(timeS*Math.PI*5),b=Math.min(1,Math.max(.09,.62+phase)),r=Math.min(1,Math.max(.09,.62-phase));
  return {blue:[0,.8*b,2.2*b],red:[2.2*r,.12*r,0]};
 }
 const blue=active&&(reducedMotion||Math.floor(timeS*5)%2===0),red=active&&(reducedMotion||!blue);return{blue:[0,blue?.8:0,blue?2.2:0],red:[red?2.2:0,red?.12:0,0]};
}
