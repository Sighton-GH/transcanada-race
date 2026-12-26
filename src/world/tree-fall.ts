/** Shared by a planted tree, its fixed collider and the streamed instance.
 * No renderer or Rapier types are required by the break calculation. */
export interface BreakableTree {
  radiusM:number; heightM:number; fullHeightM?:number; speciesIndex:number;
  source?:object;
}
export interface Fall { rest?:number; dx:number; dz:number; seconds:number; angle:number }
export const falls=new WeakMap<object,Fall>();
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
