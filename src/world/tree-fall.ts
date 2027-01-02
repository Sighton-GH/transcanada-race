/** Shared by a planted tree, its fixed collider and the streamed instance.
 * No renderer or Rapier types are required by the break calculation. */
/** Default physics activation and refresh distances for roadside trunks. */
export const TREE_COLLIDER_RADIUS_M=180,TREE_COLLIDER_REFRESH_M=20;
export interface BreakableTree {
  radiusM:number; heightM:number; fullHeightM?:number; speciesIndex:number;
  source?:object;
}
export interface Fall { atX?:number; atZ?:number; rest?:number; dx:number; dz:number; seconds:number; angle:number }
/** Saved positions survive a tile's planting list changing. Prefer a verified
 * original index; never apply a positioned fall to unrelated replacement scenery. */
export const FALL_POSITION_TOLERANCE_M=.15;
export const fallHasPlace=(fall:Fall):fall is Fall&{atX:number;atZ:number}=>Number.isFinite(fall.atX)&&Number.isFinite(fall.atZ);
export const fallPlaceDistance=(fall:Fall&{atX:number;atZ:number},tree:{x:number;z:number})=>Math.hypot(tree.x-fall.atX,tree.z-fall.atZ);
export const falls=new WeakMap<object,Fall>();
/** The same for the forest beyond the planted trees: by the list of its tile (solid-land.ts), then by number in it. */
export const landFalls=new Map<Float32Array,Map<number,Fall>>();
export let fallRevision=0;
export function changedTrees(){fallRevision++;}

/** Fictional energy tuning, not forestry data. A 36 cm trunk at 12 m
 * takes 240 kJ (a 1500 kg car at 64 km/h). Bending section modulus scales
 * with radius cubed. Give tall trees more root resistance and protect
 * mature trunks. Species also sets the radius upstream in trunkFor. */
export function breakEnergy(t:BreakableTree):number{
  if(t.radiusM>=.32)return Infinity;
  const height=t.fullHeightM??t.heightM;
  return 240000*(t.radiusM/.18)**3*Math.max(.25,height/12)*(1+.04*(t.speciesIndex%5));
}
export function afterTree(t:BreakableTree,kg:number,speed:number):number|null{
  const remaining=speed**2-2*breakEnergy(t)/kg;
  return remaining>0?Math.sqrt(remaining):null;
}

/** Rotate each basis vector about the horizontal axis normal to the fall. */
export function tilt(matrix:Float32Array,start:number,fall:Fall){
  const {dx,dz,angle}=fall,c=Math.cos(angle),s=Math.sin(angle);
  for(let j=start;j<start+12;j+=4){
    const x=matrix[j]!,y=matrix[j+1]!,z=matrix[j+2]!,along=x*dx+z*dz,shift=along*(c-1)+y*s;
    matrix[j]=x+shift*dx;matrix[j+1]=y*c-along*s;matrix[j+2]=z+shift*dz;
  }
}

/** The height of a far picture whose tree leans says how: below nothing, with the height in 2 cm, the way it falls in 64ths of a turn and the angle in 63rds of `most` (forest-shaders.ts reads it). */
export const LEAN={high:4096,turn:64,tilt:63,perMetre:50,most:2.2} as const;
export function leaningHeight(heightM:number,fall:Fall|undefined):number{
  const tilt=fall?Math.round(Math.min(1,fall.angle/LEAN.most)*LEAN.tilt):0;if(!fall||!tilt)return heightM;
  const turn=(Math.round(Math.atan2(fall.dx,fall.dz)/(2*Math.PI)*LEAN.turn)+LEAN.turn)%LEAN.turn;
  return -(Math.min(LEAN.high-1,Math.round(heightM*LEAN.perMetre))+LEAN.high*(turn+LEAN.turn*tilt));
}
/** Four corners a picture, four numbers a corner; the second is the height. */
export function leanCard(size:Float32Array,i:number,heightM:number,fall:Fall|undefined){
  const high=leaningHeight(heightM,fall);for(let c=0;c<4;c++)size[(i*4+c)*4+1]=high;
}
