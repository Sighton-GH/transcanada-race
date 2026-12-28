/** Glow of a police vehicle's blue and red lamps: they take turns, or both stay lit with reduced motion. */
export function emergencyGlow(active:boolean,timeS:number,reducedMotion:boolean):{blue:[number,number,number];red:[number,number,number]}{
 const blue=active&&(reducedMotion||Math.floor(timeS*5)%2===0),red=active&&(reducedMotion||!blue);return{blue:[0,blue?.8:0,blue?2.2:0],red:[red?2.2:0,red?.12:0,0]};
}
