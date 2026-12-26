import {helmetShell} from './race-helmet';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {CarShape} from './car-body';
import type {CarKit} from './car-kit';

export interface CabinMaterials{cabin:PBRMaterial;leather:PBRMaterial;accent:PBRMaterial;trim:PBRMaterial;carbon:PBRMaterial;suit:PBRMaterial;piping:PBRMaterial;helmet:PBRMaterial;visor:PBRMaterial;ambient:PBRMaterial;}
/** Where a driver's eyes are, metres from the ground. */
export const eyeHeight=(heightM:number)=>heightM*.845;
export const seatPlaces=(driverX:number):readonly (readonly [x:number,z:number])[]=>driverX===0?[[0,0],[-.42,-.34],[.42,-.34]]:[[-.34,0],[.34,0]];

/** The closed shell under the glass: floor, doors, front and back walls, and the shelf behind the seats. */
export function buildTub(kit:CarKit,shape:CarShape,m:CabinMaterials):{back:number;shelf:number}{
 const {design,length}=shape,c=design.canopy,{grade}=kit,front=c.front*length-.02,back=design.driverX===0?-.92:-.60,shelf=Math.min(.86,eyeHeight(shape.def.heightM)-.13),floor=.165,end=(design.openRoof?c.end:c.end)*length;
 const belt=(z:number)=>shape.belt(z),low=(z:number)=>Math.min(belt(z)-.02,z>.75?.47:.60);
 // Doors and floor, from one belt line under the seats to the other.
 const profile=(z:number):readonly (readonly [number,number])[]=>{const b=belt(z)-.006,top=shape.topAt(b,z)-.004,l=low(z);return[[b,top],[b-.018,top-.05],[b-.05,top-.20],[Math.min(b-.03,l+.02),.36],[l-.04,floor+.02],[l-.10,floor],[0,floor]];};
 const rows=[4,6,14][grade]!,n=6;
 kit.grid('cabin-floor-and-doors',m.cabin,rows,n*2,(u,v)=>{const z=back+(front-back)*v,k=u*n*2,side=k<n?-1:1,p=profile(z)[k<n?Math.round(k):Math.round(n*2-k)]!;return kit.local(side*p[0],p[1],z);},(u)=>new Vector3(u<.5?1:-1,.8,0));
 const wall=(name:string,z:number,topZ:number,topY:(x:number)=>number,facing:number)=>kit.grid(name,m.cabin,1,grade===2?10:4,(u,v)=>{const b=belt(z)-.006,x=(2*u-1)*b;return kit.local(x,floor+(topY(x)-floor)*v,z+(topZ-z)*v);},()=>new Vector3(0,.1,facing));
 wall('front-bulkhead',Math.min(front,1.02),Math.min(front,1.02),x=>shape.topAt(x,Math.min(front,1.02))-.02,-1);wall('rear-bulkhead',back,back-.16,()=>shelf,1);
 // Behind the seats, under the rear screen: a shelf that falls to the end of the glass.
 kit.grid('rear-shelf',m.cabin,grade===2?8:3,grade===2?8:4,(u,v)=>{const z=back-.16+(end+.01-(back-.16))*v,b=belt(z)-.004,x=(2*u-1)*b,edge=shape.topAt(b,z)-.012,middle=Math.min(shelf,shape.deck(z)-.03);return kit.local(x,middle+(edge-middle)*Math.abs(2*u-1)**3,z);},()=>Vector3.Up());
 if(grade===2&&!design.openRoof)for(let i=0;i<4;i++){const z=back-.30-i*.15;if(z<c.rearGlassEnd*length+.05)break;kit.box('engine-cover-rib',[belt(z)*1.05-.1*i,.018,.05],[0,Math.min(shelf,shape.deck(z)-.03)+.012,z],m.trim);}
 return{back,shelf};
}
export function buildSeats(kit:CarKit,driverX:number,m:CabinMaterials):void{
 for(const [x,dz] of seatPlaces(driverX)){
  if(kit.grade===0){kit.box('seat',[.44,.62,.14],[x,.62,-.40+dz],m.leather,{turn:[-.22,0,0]});continue;}
  kit.box('sculpted-seat-cushion',[.40,.14,.50],[x,.30,-.10+dz],m.leather,{round:.06,turn:[-.12,0,0]});
  kit.box('sculpted-seat-back',[.42,.66,.13],[x,.63,-.42+dz],m.leather,{round:.06,turn:[-.24,0,0]});
  kit.box('seat-headrest',[.25,.19,.10],[x,.985,-.515+dz],m.leather,{round:.045,turn:[-.18,0,0]});
  for(const side of [-1,1]){
   kit.box('seat-bolster',[.09,.44,.20],[x+side*.205,.62,-.35+dz],m.cabin,{round:.04,turn:[-.24,side*-.18,0]});kit.box('seat-thigh-bolster',[.08,.13,.44],[x+side*.20,.335,-.10+dz],m.cabin,{round:.035,turn:[-.12,0,0]});
   if(kit.grade===2){kit.tube('seat-piping',[kit.local(x+side*.155,.37,.13+dz),kit.local(x+side*.155,.365,-.28+dz)],.0035,m.accent);kit.tube('seat-piping',[kit.local(x+side*.15,.40,-.31+dz),kit.local(x+side*.13,.90,-.42+dz)],.0035,m.accent);}
  }
 }
}
/** Somebody at the wheel: helmet with a dark visor, race suit, both hands on the rim. */
export function buildDriver(kit:CarKit,x:number,heightM:number,m:CabinMaterials,moving:boolean){
 const start=kit.meshes.length,eye=eyeHeight(heightM),{grade}=kit,head=eye+.012,z=-.075;
 helmetShell(kit,x,head,z,m.helmet,m.visor,m.suit,m.piping,!moving);
 const pivot=(name:string,at:Vector3)=>{
  const node=new TransformNode(name,kit.scene);node.parent=kit.root;node.position.copyFrom(at);return node;
 };
 const neck=moving?pivot('head-restraint',kit.local(x,head-.13,z)):null;
 if(neck)for(const mesh of kit.meshes.slice(start)){
  mesh.parent=neck;mesh.position.subtractInPlace(neck.position);
 }
 const arms:{side:number;forearm:TransformNode;glove:TransformNode}[]=[];
 kit.oval('driver-restraint',[.295,.11,.22],[x,head-.15,z-.025],m.suit);
 kit.box('driver-chest',[.38,.46,.23],[x,head-.40,z-.065],m.suit,{round:.10,turn:[-.20,0,0]});
 for(const side of [-1,1]){
  const shoulder=kit.local(x+side*.17,head-.24,z-.09),elbow=kit.local(x+side*.23,head-.48,.10),hand=kit.local(x+side*.172,eye-.362,.40);
  const sleeve=moving?[shoulder,elbow]:[shoulder,elbow,hand];
  kit.tube('driver-arm',sleeve,.049,m.suit);
  if(moving){
   const forearm=pivot('forearm',elbow),glove=pivot('grip',hand);
   kit.tube('gauntlet',[Vector3.Zero(),new Vector3(0,0,.33)],.046,m.suit,forearm);
   kit.oval('driver-glove',[.082,.104,.092],[0,0,0],m.helmet,{segments:3,parent:glove});
   arms.push({side,forearm,glove});
  }else kit.oval('driver-glove',[.082,.104,.092],[hand.x,eye-.362,.40],m.helmet,{segments:3});
  kit.tube('driver-leg',[kit.local(x+side*.09,.44,-.18),kit.local(x+side*.12,.50,.30),kit.local(x+side*.07,.28,.78)],.068,m.suit);
  kit.box('driver-boot',[.094,.105,.18],[x+side*.07,.27,.835],m.suit,{round:.035});
  const strap=[[.045,head-.57,.015],[.11,head-.29,-.034],[.108,head-.177,-.14],[.10,head-.22,-.476]] as const;
  kit.grid('driver-harness',m.piping,3,1,(u,v)=>{
   const [dx,y,depth]=strap[Math.round(v*3)]!;
   return kit.local(x+side*dx+(u-.5)*.046,y,depth);
  },(_,v)=>new Vector3(0,v,1-v));
  if(grade)kit.tube('sleeve-piping',sleeve.map(p=>p.add(new Vector3(side*.047,0,0))),.004,m.piping);
 }
 // Regrip on large locks. Keep the wrists on opposite sides of the rim.
 const pose=(angle:number,braking:number,still:boolean)=>{
  if(!neck)return;
  neck.rotation.z=still?0:Math.sin(angle)*.045;
  neck.rotation.x=still?0:Math.min(1,Math.max(0,(braking-4)/6))*.055;
  const a=still?0:Math.max(-1,Math.min(1,angle));
  for(const {side,forearm,glove} of arms){
   const h=Math.max(-.128,side*.16*Math.sin(a));
   glove.position.set(x+side*.172*Math.cos(a),eye-.362-kit.cog+h*Math.cos(.30),.40+h*Math.sin(.30));
   glove.rotation.z=a;
   const dx=glove.position.x-forearm.position.x,dy=glove.position.y-forearm.position.y,dz=glove.position.z-forearm.position.z;
   forearm.rotation.set(-Math.atan2(dy,Math.hypot(dx,dz)),Math.atan2(dx,dz),0);
   forearm.scaling.z=Math.hypot(dx,dy,dz)/.33;
  }
 };
 pose(0,0,false);return pose;
}
