import {recoveryCableLength,recoveryCue,recoveryTowLength,type RecoveryCue} from '../race/recovery-visuals';
import type {ReplayFrame,ReplayVehicle} from '../race/replay';
import {getVehicleDefinition} from '../vehicles';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import type {Scene} from '@babylonjs/core/scene';
import type {WorldActorScene} from '../ai/world-actors';
import type {Vec3,VehicleState} from '../vehicles';
type Pose=Pick<VehicleState,'definitionId'|'position'|'heading'|'rotation'>;
const replayPose=(v:ReplayVehicle):Pose=>({definitionId:v.carId,position:{x:v.x,y:v.y,z:v.z},heading:v.heading,rotation:v.rotation});
export function winches(scene:Scene){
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

 let replaying=false;
 return (actors:WorldActorScene|undefined,origin:Vec3,replay?:ReplayFrame)=>{
  const now=scene.getEngine().getDeltaTime()/1000;
  // A seek (or leaving a recording) must not inherit the last live/replayed screen.
  if(replaying!==!!replay){for(const s of screens){s.cover.setEnabled(false);s.height=0;s.id='';}replaying=!!replay;}
  let usedCones=0,used=0;
  for(const s of screens)s.seen=false;
  const draw=(id:string,v:Pose,cue:RecoveryCue,target:Vec3|undefined)=>{
   const p=v.position;
   if(cue.cones&&usedCones+4<=cones.length){
    const d=getVehicleDefinition(v.definitionId),c=Math.cos(v.heading),sn=Math.sin(v.heading);
    const grade=v.rotation?2*(v.rotation.y*v.rotation.z-v.rotation.w*v.rotation.x):0;
    for(let i=0;i<4;i++){
     const m=cones[usedCones++],back=d.lengthM*.5+1.5+i*2.1,side=-1.15+i*.35;
     m.position.set(p.x-origin.x-back*sn+side*c,p.y-origin.y-d.cogHeightM+.31-grade*back,p.z-origin.z-back*c-side*sn);
     m.setEnabled(true);
    }
   }
   if(cue.screenFraction){
    let s=screens.find(v=>v.id===id)??screens.find(v=>!v.id);
    if(!s){s=screen();screens.push(s);}
    const d=getVehicleDefinition(v.definitionId),h=Math.max(d.widthM,d.heightM)+.65;
    s.id=id;s.seen=true;s.height=h*cue.screenFraction;
    s.base=p.y-d.cogHeightM-.12;s.x=p.x;s.z=p.z;
    const m=s.cover;m.setEnabled(true);
    m.position.set(p.x-origin.x,s.base-origin.y+s.height/2,p.z-origin.z);
    m.rotation.y=v.heading;m.scaling.set(Math.max(d.widthM,d.heightM)+.5,s.height,d.lengthM+.65);
   }
   // Historical files still decode, but stale offsets or endpoints separated
   // by a geometry migration cannot stretch meshes across the landscape.
   if(cue.anchorOffset&&used<cables.length){
    const {x,z}=cue.anchorOffset,length=recoveryCableLength(x,z);
    if(length!==undefined){
     const c=Math.cos(v.heading),sn=Math.sin(v.heading),a={x:p.x+c*x+sn*z,z:p.z-sn*x+c*z},b=p,m=cables[used++];
     m.position.set((a.x+b.x)*.5-origin.x,b.y-origin.y-.25,(a.z+b.z)*.5-origin.z);
     m.rotation.set(0,Math.atan2(b.x-a.x,b.z-a.z),0);
     m.scaling.z=length;m.setEnabled(true);
    }
   }
   if(target&&used<cables.length){
    const a=p,b=target,length=recoveryTowLength(a,b);
    if(length!==undefined){
     const x=b.x-a.x,y=b.y-a.y+.55,z=b.z-a.z,m=cables[used++];
     m.position.set((a.x+b.x)*.5-origin.x,(a.y+b.y)*.5-origin.y-.275,(a.z+b.z)*.5-origin.z);
     m.rotation.set(-Math.atan2(y,Math.hypot(x,z)),Math.atan2(x,z),0);
     m.scaling.z=length;m.setEnabled(true);
    }
   }
  };
  if(replay)for(const v of replay.vehicles){
   if(!v.recovery)continue;
   const target=v.recovery.hookedTo?replay.vehicles.find(a=>a.id===v.recovery!.hookedTo):undefined;
   draw(v.id,replayPose(v),v.recovery,target?{x:target.x,y:target.y,z:target.z}:undefined);
  }else if(actors)for(const actor of actors.ground.values()){
   const cue=recoveryCue(actor,actors.ground);
   if(cue)draw(actor.id,actor.vehicle,cue,cue.hookedTo?actors.ground.get(cue.hookedTo)?.vehicle.position:undefined);
  }
  for(;usedCones<cones.length;usedCones++)cones[usedCones].setEnabled(false);
  for(;used<cables.length;used++)cables[used].setEnabled(false);
  for(const s of screens)if(!s.seen&&s.id){
   // Live scenery recedes smoothly; a recording instead uses the sampled cue.
   s.height=actors&&!replay?Math.max(0,s.height-Math.min(.1,now)*1.7):0;
   s.cover.scaling.y=s.height;s.cover.position.set(s.x-origin.x,s.base-origin.y+s.height/2,s.z-origin.z);
   if(!s.height){s.cover.setEnabled(false);s.id='';}
  }
 };
}
