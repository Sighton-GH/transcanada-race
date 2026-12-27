import {SCREEN_SECONDS} from '../ai/incident';
import {getVehicleDefinition} from '../vehicles';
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
 const canvas=new StandardMaterial('recovery canvas',scene);
 canvas.diffuseColor.set(.92,.29,.04);canvas.backFaceCulling=false;
 const stripe=new StandardMaterial('reflective tape',scene);
 stripe.diffuseColor.set(.92,.95,.89);stripe.emissiveColor.set(.3,.32,.3);
 function screen(){
   const cover=MeshBuilder.CreateBox('portable work screen',{size:1},scene);
   cover.material=canvas;cover.isPickable=false;cover.setEnabled(false);
   for(const y of [-.26,.26]){
    const band=MeshBuilder.CreateBox('recovery tape',{width:1.005,depth:1.005,height:.055},scene);
    band.parent=cover;band.position.y=y;band.material=stripe;band.isPickable=false;
   }
   return {cover,id:'',height:0,base:0,x:0,z:0,seen:false};
 }
 const screens=Array.from({length:4},screen);
 function marker(){
  const cone=MeshBuilder.CreateCylinder('incident cone',{height:.62,diameterBottom:.36,diameterTop:.065,tessellation:8},scene);
  cone.isPickable=false;cone.material=canvas;cone.setEnabled(false);
  const tape=MeshBuilder.CreateCylinder('incident reflector',{height:.09,diameterTop:.16,diameterBottom:.205,tessellation:8},scene);
  tape.parent=cone;tape.position.y=.08;tape.material=stripe;tape.isPickable=false;
  const foot=MeshBuilder.CreateBox('cone base',{width:.41,depth:.41,height:.046},scene);
  foot.parent=cone;foot.position.y=-.29;foot.material=finish;foot.isPickable=false;
  return cone;
 }
 const cones=Array.from({length:24},marker);

 return (actors:WorldActorScene|undefined,origin:Vec3)=>{
  const now=scene.getEngine().getDeltaTime()/1000;
  let usedCones=0;
  if(actors)for(const unit of actors.ground.values()){
   if(!unit.crew||unit.crew.slot!==0||!unit.crew.job||!unit.emergencyLights)continue;
   const wreck=actors.ground.get(unit.crew.job),v=unit.vehicle;
   if(!wreck||wreck.incident?.clear||Math.abs(v.speedMps)>1||
      Math.abs(wreck.progressM-unit.progressM)>55||usedCones+4>cones.length)continue;
   const d=getVehicleDefinition(v.definitionId),p=v.position,c=Math.cos(v.heading),sn=Math.sin(v.heading);
   const grade=v.rotation?2*(v.rotation.y*v.rotation.z-v.rotation.w*v.rotation.x):0;
   for(let i=0;i<4;i++){
    const m=cones[usedCones++],back=d.lengthM*.5+1.5+i*2.1,side=-1.15+i*.35;
    m.position.set(p.x-origin.x-back*sn+side*c,p.y-origin.y-d.cogHeightM+.31-grade*back,p.z-origin.z-back*c-side*sn);
    m.setEnabled(true);
   }
  }
  for(;usedCones<cones.length;usedCones++)cones[usedCones].setEnabled(false);
  for(const s of screens)s.seen=false;
  if(actors)for(const a of actors.ground.values()){
   const work=a.incident?.recovery?.work;
   if(!work)continue;
   let s=screens.find(v=>v.id===a.id)??screens.find(v=>!v.id);
   if(!s){s=screen();screens.push(s);}
   const v=a.vehicle,d=getVehicleDefinition(v.definitionId),p=v.position;
   const h=Math.max(d.widthM,d.heightM)+.65;
   s.id=a.id;s.seen=true;s.height=h*Math.min(1,work/SCREEN_SECONDS);
   s.base=p.y-d.cogHeightM-.12;s.x=p.x;s.z=p.z;
   const m=s.cover;m.setEnabled(true);
   m.position.set(p.x-origin.x,s.base-origin.y+s.height/2,p.z-origin.z);
   m.rotation.y=v.heading;m.scaling.set(Math.max(d.widthM,d.heightM)+.5,s.height,d.lengthM+.65);
  }
  for(const s of screens)if(!s.seen&&s.id){
   s.height=actors?Math.max(0,s.height-Math.min(.1,now)*1.7):0;
   s.cover.scaling.y=s.height;s.cover.position.set(s.x-origin.x,s.base-origin.y+s.height/2,s.z-origin.z);
   if(!s.height){s.cover.setEnabled(false);s.id='';}
  }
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
