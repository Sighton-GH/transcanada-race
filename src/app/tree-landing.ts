import {trials} from '../trials/pack-2';
import {frameSupports,postBends} from '../world/roadside-damage';
import {applyCollision,getVehicleDefinition,type Vec3,type VehicleState} from '../vehicles';
import type {SolidTrunk} from './tree-colliders';
import {afterTree,changedTrees,type Fall} from '../world/tree-fall';
import type {Collider,RigidBody} from '@dimforge/rapier3d-compat';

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
const angular=new WeakMap<Fall,number>();
export function hingeSpeed(angle:number,omega:number,length:number,dt:number){
 return Math.max(0,omega+dt*(14.715*Math.sin(angle)/Math.max(.4,length)-.24*omega));
}
export function fallOn(tree:SolidTrunk,f:Fall,dt:number,ground?:Ground){
  const rest=f.rest??=ground?restingAngle(tree,f,ground):Math.PI/2;
  if(f.angle>=rest)return false;
  changedTrees();f.seconds+=dt;
  if(trials.props==='c'){
    const speed=hingeSpeed(f.angle,angular.get(f)??.76,tree.fullHeightM??tree.heightM,dt);
    angular.set(f,speed);f.angle=Math.min(rest,f.angle+speed*dt);return true;
  }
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

import RAPIER,{type World} from '@dimforge/rapier3d-compat';
const joints=new WeakMap<Fall,{root:RigidBody;beam:RigidBody;axis:Vec3}>();
export function unpin(world:World,f?:Fall){
 if(!f)return;
 const pair=joints.get(f);
 if(!pair)return;
 world.removeRigidBody(pair.beam);world.removeRigidBody(pair.root);joints.delete(f);
}
export function hingeAxis(dx:number,dz:number){
 const length=Math.hypot(dx,dz);
 return length>0?{x:dz/length,y:0,z:-dx/length}:{x:1,y:0,z:0};
}
/** The base and the falling member share an anchor. Both follow origin
 * shifts through the world's body iterator. Contacts determine where it stops. */
export function swing(world:World,origin:Readonly<Vec3>,tree:SolidTrunk,f:Fall,dt:number){
 let pair=joints.get(f);
 const axis=pair?.axis??hingeAxis(f.dx,f.dz);
 if(!pair){
  const r=tree.radiusM,h=(tree.fullHeightM??tree.heightM)*(postBends.has(tree)?.5:.38);
  const x=tree.x-origin.x,y=tree.y+r-origin.y,z=tree.z-origin.z;
  const root=world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x,y,z));
  const sin=Math.sin(f.angle/2);
  const beam=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x,y,z)
   .setRotation({x:axis.x*sin,y:0,z:axis.z*sin,w:Math.cos(f.angle/2)}).setAngularDamping(.3).setCcdEnabled(true));
  world.createCollider(RAPIER.ColliderDesc.cylinder(h,r).setTranslation(0,h,0)
   .setDensity(postBends.has(tree)?330:650).setFriction(.75).setCollisionGroups(0x0040ffff),beam);
  const zero={x:0,y:0,z:0};
  const joint=RAPIER.JointData.revolute(zero,zero,axis);
  joint.limitsEnabled=true;joint.limits=[0,Math.PI*.85];
  world.createImpulseJoint(joint,root,beam,true);
  const rate=angular.get(f)??.76;
  beam.setAngvel({x:axis.x*rate,y:0,z:axis.z*rate},true);
  joints.set(f,pair={root,beam,axis});
 }
 const q=pair.beam.rotation(),w=pair.beam.angvel();
 const angle=Math.atan2(2*q.w*(q.x*axis.x+q.z*axis.z),1-2*(q.x*q.x+q.z*q.z));
 angular.set(f,w.x*axis.x+w.z*axis.z);
 f.seconds+=dt;
 if(Math.abs(angle-f.angle)>.00001){f.angle=Math.max(0,angle);changedTrees();}
}
