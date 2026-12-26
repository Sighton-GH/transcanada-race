import {applyCollision,getVehicleDefinition,type VehicleState} from '../vehicles';
import type {SolidTrunk} from './tree-colliders';
import type {Fall} from '../world/tree-fall';

type Ground=(x:number,z:number,y:number)=>number|undefined;
/** Fit a rigid trunk to the highest support along it. Probe from the
 * original base, ignoring steep walls and geometry far overhead. */
export function restingAngle(tree:SolidTrunk,f:Fall,ground:Ground){
  const length=(tree.fullHeightM??tree.heightM)*.76;
  let slope=-Infinity;
  for(let i=1;i<=10;i++){
    const d=length*i/10,y=ground(tree.x+d*f.dx,tree.z+d*f.dz,tree.y);
    if(y!==undefined)slope=Math.max(slope,(y-tree.y)/d);
  }
  return Math.PI/2-Math.atan(slope===-Infinity?0:Math.max(-.6,Math.min(.6,slope)));
}

const struck=new WeakMap<Fall,WeakSet<VehicleState>>();
/** Test the falling segment against the oriented cabin, independently
 * of the later horizontal log collision. Pay once per vehicle and fall. */
export function hitByTree(t:SolidTrunk,f:Fall,car:VehicleState){
  const h=t.fullHeightM??t.heightM,r=t.radiusM;
  const x=t.x-car.position.x,z=t.z-car.position.z;
  if(x*x+z*z>(h+6)**2||struck.get(f)?.has(car))return;
  const def=getVehicleDefinition(car.definitionId),s=Math.sin(car.heading),c=Math.cos(car.heading);
  const reach=Math.sin(f.angle),rise=Math.cos(f.angle);
  let lo=0,hi=h*.76;
  const clip=(start:number,delta:number,half:number)=>{
    if(Math.abs(delta)<1e-8)return Math.abs(start)<=half;
    const a=(-half-start)/delta,b=(half-start)/delta;
    lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));return lo<=hi;
  };
  if(!clip(x*c-z*s,(f.dx*c-f.dz*s)*reach,def.widthM*.5+r)||
     !clip(x*s+z*c,(f.dx*s+f.dz*c)*reach,def.lengthM*.46+r)||
     !clip(t.y-car.position.y+def.cogHeightM-def.heightM/2,rise,def.heightM/2+r))return;
  let hits=struck.get(f);if(!hits)struck.set(f,hits=new WeakSet());
  hits.add(car);
  // Tapered wet wood at an effective 360 kg/m³. Transfer a fraction
  // of the potential energy lost at this point of the trunk.
  const mass=Math.PI*r*r*h*360;
  const deltaVMps=Math.sqrt(2*9.81*hi*(1-rise)*mass/(mass+def.massKg));
  if(deltaVMps<2.8)return;
  const side:'left'|'right'=x*c-z*s<0?'left':'right';
  const totalled=applyCollision(car,{side,deltaVMps});
  return {side,deltaVMps,totalled};
}
