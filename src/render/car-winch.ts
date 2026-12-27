import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import type {Scene} from '@babylonjs/core/scene';
import type {WorldActorScene} from '../ai/world-actors';
import type {Vec3} from '../vehicles';
import {trials} from '../trials/pack-2';
export function winches(scene:Scene){
 if(trials.rescue==='now')return;
 const finish=new StandardMaterial('winch',scene);
 finish.diffuseColor.set(.29,.27,.18);
 const cables=Array.from({length:4},()=>{
   const m=MeshBuilder.CreateBox('tow-line',{width:.042,height:.042,depth:1},scene);
   m.material=finish;m.isPickable=false;m.setEnabled(false);return m;
 });
 return (actors:WorldActorScene|undefined,origin:Vec3)=>{
  let used=0;
  if(actors)for(const truck of actors.ground.values()){
   if(truck.incident?.anchor&&!truck.incident.clear&&used<cables.length){
     const a=truck.incident.anchor,b=truck.vehicle.position,m=cables[used++];
     m.position.set((a.x+b.x)*.5-origin.x,b.y-origin.y-.25,(a.z+b.z)*.5-origin.z);
     m.rotation.set(0,Math.atan2(b.x-a.x,b.z-a.z),0);
     m.scaling.z=Math.hypot(b.x-a.x,b.z-a.z);m.setEnabled(true);
   }
   if(!truck.crew?.hooked||!truck.crew.job||used===cables.length)continue;
   const wreck=actors.ground.get(truck.crew.job);if(!wreck)continue;
   const a=truck.vehicle.position,b=wreck.vehicle.position,m=cables[used++];
   const x=b.x-a.x,y=b.y-a.y+.55,z=b.z-a.z;
   m.position.set((a.x+b.x)*.5-origin.x,(a.y+b.y)*.5-origin.y-.275,(a.z+b.z)*.5-origin.z);
   m.rotation.set(-Math.atan2(y,Math.hypot(x,z)),Math.atan2(x,z),0);
   m.scaling.z=Math.hypot(x,y,z);m.setEnabled(true);
  }
  for(;used<cables.length;used++)cables[used].setEnabled(false);
 };
}
