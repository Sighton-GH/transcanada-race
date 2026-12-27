import {Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {VehicleState,VehicleDefinition} from '../vehicles/types';
import type {CarVisual} from './car';
import type {CarKit} from './car-kit';
import {trials} from '../trials/pack-2';

export function roadDebris(root:TransformNode,kit:CarKit,def:VehicleDefinition,wheels:CarVisual['wheels'],paint:CarVisual['paint']){
 if(trials.shape==='now')return;
 const bike=def.bodyStyle==='motorcycle'||wheels.length===2;
 const slots=new Map<number,TransformNode>();
 for(const w of wheels){
  const i=(w.front?0:2)+(bike||w.steer.position.x<0?0:1);
  if(!slots.has(i))slots.set(i,w.steer);
 }
 const trim=kit.meshes.filter(m=>/bumper|rear-guard/.test(m.name));
 if(!bike)for(let i=4;i<6;i++){
  const bar=kit.box('released-panel',[def.widthM*.92,.24,.21],[0,0,0],paint,{round:.035});
  bar.setEnabled(false);slots.set(i,bar);
 }
 const home=Array.from(slots,([i,node])=>({i,node,parent:node.parent,p:node.position.clone(),q:new Quaternion(),away:false}));
 const inv=new Quaternion(),turn=new Quaternion(),offset=new Vector3();
 return (s:VehicleState)=>{
  const a=s.damage.loose,r=s.rotation,p=s.position;
  for(const item of home){
   const {i,node}=item,k=i*7;
   const free=!!a&&Math.hypot(a[k+3],a[k+4],a[k+5],a[k+6])>.5;
   if(free!==item.away){
    item.away=free;
    if(i>=4)for(const m of trim)if((/rear/.test(m.name)?5:4)===i)m.setEnabled(!free);
    if(!free){
     node.parent=item.parent;node.rotationQuaternion=null;node.position.copyFrom(item.p);node.setEnabled(i<4);
    }
   }
   if(!a||!free)continue;
   node.parent=root;
   if(r)inv.set(-r.x,-r.y,-r.z,r.w);
   else Quaternion.RotationYawPitchRollToRef(-s.heading,0,0,inv);
   offset.set(a[k]-p.x,a[k+1]-p.y,a[k+2]-p.z);
   node.setEnabled(offset.lengthSquared()<360000);
   offset.rotateByQuaternionToRef(inv,node.position);
   turn.set(a[k+3],a[k+4],a[k+5],a[k+6]);
   inv.multiplyToRef(turn,item.q);node.rotationQuaternion=item.q;
   if(i<4)for(const w of wheels)if(w.steer===node)w.spin.rotation.x=0;
  }
 };
}
