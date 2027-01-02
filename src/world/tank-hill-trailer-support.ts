import type {Quaternion,Vec3} from './geodesy';
import type {TankHillBody} from './tank-hill-obstructions';
import {getVehicleDefinition} from '../vehicles/definitions';
import {isRig,units,segments} from '../vehicles/traffic-rigs';
interface RigPose {heading:number;rotation?:Quaternion;definitionId?:string;carId?:string;trailerPoses?:number[];hitches?:number[];steer?:number;steeringAngleRad?:number}
export interface TankHillRigWheel {start:Vec3;contact:Vec3;up:Vec3;restM:number;travel:number;recorded:boolean}
export interface TankHillRigUnit {center:Vec3;heading:number;body:TankHillBody;wheels:TankHillRigWheel[]}
const add=(a:Vec3,b:Vec3):Vec3=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const mul=(a:Vec3,s:number):Vec3=>({x:a.x*s,y:a.y*s,z:a.z*s});
const product=(a:Quaternion,b:Quaternion):Quaternion=>({x:a.w*b.x+a.x*b.w+a.y*b.z-a.z*b.y,y:a.w*b.y-a.x*b.z+a.y*b.w+a.z*b.x,z:a.w*b.z+a.x*b.y-a.y*b.x+a.z*b.w,w:a.w*b.w-a.x*b.x-a.y*b.y-a.z*b.z});
function rotate(q:Quaternion,v:Vec3):Vec3{
 const a=product(product(q,{...v,w:0}),{x:-q.x,y:-q.y,z:-q.z,w:q.w});return {x:a.x,y:a.y,z:a.z};
}
const yaw=(h:number):Quaternion=>({x:0,y:Math.sin(h/2),z:0,w:Math.cos(h/2)});
/** Actual TrailerTrain bogies and suspension rays (physics-world.ts).
 * For recorded physical rigs retain the four saved spring deflections.
 * Default straight/legacy rigs follow the exact game's coupling layout.
 * Do not independently translate relative trailers: that would break hitches. */
export function tankHillRigUnits(position:Vec3,pose:RigPose):TankHillRigUnit[]{
 const id=pose.definitionId??pose.carId??'';if(!isRig(id)||units[id].length<2)return [];
 const d=getVehicleDefinition(id),sizes=units[id],q=pose.rotation??yaw(pose.heading),recorded=pose.trailerPoses;
 if(recorded&&recorded.length!==(sizes.length-1)*17)throw Error('Historical Tank Hill trailer articulation is not verified');
 const result:TankHillRigUnit[]=[],parts=segments(d,pose.steer??pose.steeringAngleRad??0,pose.hitches,[],recorded);
 const unit=(center:Vec3,turn:Quaternion,length:number,wheels:TankHillRigWheel[])=>{
  const forward=rotate(turn,{x:0,y:0,z:1}),heading=Math.atan2(forward.x,forward.z),body={lengthM:length,widthM:d.widthM,heightM:d.heightM,cogHeightM:d.cogHeightM};result.push({center,heading,body,wheels});
 };
 const tractorCenter=add(position,rotate(q,{x:0,y:0,z:(d.lengthM-sizes[0]!)/2})),renderTractor=parts[0]!;
 unit(tractorCenter,q,sizes[0]!,[]);
 const visual=add(position,rotate(q,{x:renderTractor.x,y:0,z:renderTractor.z}));
 if(Math.hypot(tractorCenter.x-visual.x,tractorCenter.y-visual.y,tractorCenter.z-visual.z)>.02||Math.abs(renderTractor.angle)>.001)unit(visual,product(q,yaw(renderTractor.angle)),sizes[0]!,[]);
 let pivot=add(position,rotate(q,{x:0,y:0,z:d.lengthM/2-sizes[0]!}));
 for(let i=1;i<sizes.length;i++){
  const length=sizes[i]!,k=(i-1)*17,relative=recorded?{x:recorded[k+3]!,y:recorded[k+4]!,z:recorded[k+5]!,w:recorded[k+6]!}:yaw(pose.hitches?.[i*2]??0),turn=product(q,relative);
  const reach=rotate(turn,{x:0,y:0,z:length/2}),coupled=add(pivot,mul(reach,-1));pivot=add(coupled,mul(reach,-1));
  const anchors:Array<{center:Vec3;turn:Quaternion;physical:boolean}>=[];
  if(recorded){
   const center=add(position,rotate(q,{x:recorded[k]!,y:recorded[k+1]!,z:recorded[k+2]!}));anchors.push({center,turn,physical:true});
   // The actual save restorer constrains relative orientation to the
   // coupling; playback uses the recorded relative center directly.
   if(Math.hypot(center.x-coupled.x,center.y-coupled.y,center.z-coupled.z)>.02)anchors.push({center:coupled,turn,physical:true});
  }else{
   const v=parts[i]!,center=add(position,rotate(q,{x:v.x,y:0,z:v.z})),visualTurn=product(q,yaw(v.angle));
   // Replay/live distant traffic without exact joint poses use the game
   // renderer's real steer/hitch curve, not a guessed straight truck.
   anchors.push({center,turn:visualTurn,physical:false});
   if(pose.definitionId&&(Math.hypot(center.x-coupled.x,center.y-coupled.y,center.z-coupled.z)>.02||Math.abs(v.angle-(pose.hitches?.[i*2]??0))>.001))anchors.push({center:coupled,turn,physical:false});
  }
  for(const {center,turn:orientation,physical} of anchors){const wheels:TankHillRigWheel[]=[],up=rotate(orientation,{x:0,y:1,z:0});
   for(let j=0;j<4;j++){
    const bogie=d.lengthM<15?(j<2?3.32:2.44):(j<2?2.39:1.14),travel=physical?recorded![k+13+j]!:0,restM=d.cogHeightM+.32;
    const start=add(center,rotate(orientation,{x:(j%2?1:-1)*d.widthM*.41,y:.32,z:-length/2+bogie})),contact=add(start,mul(up,-(restM-travel)));
    wheels.push({start,contact,up,restM,travel,recorded:physical});
   }
   unit(center,orientation,length,wheels);
  }
 }
 return result;
}
