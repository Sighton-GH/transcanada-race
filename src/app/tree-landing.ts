import {frameSupports,postBends} from '../world/roadside-damage';
import {applyCollision,getVehicleDefinition,type Vec3,type VehicleState} from '../vehicles';
import type {SolidTrunk} from './tree-colliders';
import {afterTree,changedTrees,type Fall} from '../world/tree-fall';
import type {Collider,RigidBody} from '@dimforge/rapier3d-compat';

type Ground=(x:number,z:number,y:number)=>number|undefined;
/** What stands in the way of a fall: how far off, and how high it reaches over the foot of what falls. */
export type InTheWay = (x: number, y: number, z: number, dx: number, dz: number, reachM: number) => { awayM: number; highM: number } | null;
/** Where a falling trunk, pole or lamp comes to lie: on the highest ground along it, or leaning on the building or wall that it meets first. */
export function restingAngle(tree:SolidTrunk,f:Fall,ground:Ground,inTheWay?:InTheWay){
  const length=(tree.fullHeightM??tree.heightM)*.76;
  let slope=-Infinity;
  for(let i=1;i<=10;i++){
    const d=length*i/10,y=ground(tree.x+d*f.dx,tree.z+d*f.dz,tree.y);
    if(y!==undefined)slope=Math.max(slope,(y-tree.y)/d);
  }
  const lying=Math.PI/2-Math.atan(slope===-Infinity?0:Math.max(-.6,Math.min(.6,slope))), wall=inTheWay?.(tree.x,tree.y,tree.z,f.dx,f.dz,length);
  if(!wall)return lying;
  return Math.min(lying,Math.hypot(wall.awayM,wall.highM)<length?Math.atan2(wall.awayM,wall.highM):Math.asin(Math.min(1,wall.awayM/length)));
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
  // Tapered wet wood at an effective 360 kg/m³. Transfer a fraction
  // of the potential energy lost at this point of the trunk.
  const mass=Math.PI*r*r*h*360;
  const deltaVMps=Math.sqrt(2*9.81*hi*(1-rise)*mass/(mass+def.massKg));
  if(deltaVMps<2.8)return;
  // An early light brush is not a paid impact: a later fall can still hurt.
  let hits=struck.get(f);if(!hits)struck.set(f,hits=new WeakSet());
  hits.add(car);
  const side:'left'|'right'=x*c-z*s<0?'left':'right';
  const totalled=applyCollision(car,{side,deltaVMps});
  return {side,deltaVMps,totalled};
}

/** Whether the swept front of a car meets a trunk in this step. */
export function meetsTrunk(car:VehicleState,speed:number,dt:number,tree:SolidTrunk){
  const def=getVehicleDefinition(car.definitionId),c=Math.cos(car.heading),s=Math.sin(car.heading),{x,y,z}=car.position;
  const dx=tree.x-x,dz=tree.z-z,front=dx*s+dz*c,side=Math.abs(dx*c-dz*s);
  return front>=0&&front<=def.lengthM*.46+tree.radiusM+speed*dt&&side<=def.widthM*.455+tree.radiusM&&y>=tree.y&&y<=tree.y+tree.heightM+1;
}
/** Breaks a trunk where the car has the energy for it, and takes that energy from the car. */
/** Share of the work of breaking a trunk that goes into the car, as a speed. */
const TREE_HARM=.55;
export function fell(car:VehicleState,body:RigidBody,tree:SolidTrunk){
  const v=body.linvel(),speed=Math.hypot(v.x,v.z),kg=getVehicleDefinition(car.definitionId).massKg;
  let left=afterTree(tree,kg,speed);
  if(postBends.has(tree)){
    // Fictional steel fixture. Pay for the anchors, then accelerate the frame.
    const mass=18*(tree.radiusM/.055)**2*(frameSupports.get(tree)?.length??1);
    const remaining=speed**2-2*mass*800/kg;
    if(remaining<=0)return;
    left=Math.sqrt(remaining)*kg/(kg+mass);
    // Local panel damage can occur below the chassis delta-v threshold.
    car.damage.body=Math.min(1,car.damage.body+Math.min(.08,mass*speed/150000));
  }
  if(left===null)return;
  const fall:Fall={dx:v.x/speed,dz:v.z/speed,seconds:0,angle:0};
  body.setLinvel({x:fall.dx*left,y:v.y,z:fall.dz*left},true);
  // What broke the trunk also bent the car. Past the speed at which a tree gives way it takes ever less speed off the car,
  // but no less work, so the harm goes by that: a share of the speed at which a wall would have taken as much.
  const harmMps=postBends.has(tree)?speed-left:Math.max(speed-left,TREE_HARM*Math.sqrt(speed**2-left**2));
  return {tree,fall,deltaVMps:speed-left,harmMps};
}
/** One step of a fall. False once the trunk lies still. */
export function fallOn(tree:SolidTrunk,f:Fall,dt:number,ground?:Ground,inTheWay?:InTheWay){
  const rest=f.rest??=ground?restingAngle(tree,f,ground,inTheWay):Math.PI/2;
  if(f.angle>=rest)return false;
  changedTrees();f.seconds+=dt;
  f.angle=rest*Math.min(1,f.seconds/Math.sqrt((tree.fullHeightM??tree.heightM)/9.81))**1.65;
  return true;
}
/** Lays the trunk's cylinder along the ground. */
export function layDown(collider:Collider,tree:SolidTrunk,f:Fall,origin:Readonly<Vec3>){
  const half=(tree.fullHeightM??tree.heightM)*.38;
  collider.setHalfHeight(half);collider.setRotation({x:f.dz*Math.sin(f.angle/2),y:0,z:-f.dx*Math.sin(f.angle/2),w:Math.cos(f.angle/2)});
  collider.setTranslation({x:tree.x+half*f.dx*Math.sin(f.angle)-origin.x,y:tree.y+tree.radiusM+half*Math.cos(f.angle)-origin.y,z:tree.z+half*f.dz*Math.sin(f.angle)-origin.z});
  collider.setEnabled(true);
}
