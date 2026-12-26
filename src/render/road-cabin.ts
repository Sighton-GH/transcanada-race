import {mountHelmet,pivot,steeringRim} from './driver-motion';
import {helmetShell} from './race-helmet';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {CarShape} from './car-body';
import type {CarKit} from './car-kit';

export interface RoadCabinMaterials{cabin:PBRMaterial;seat:PBRMaterial;visor:PBRMaterial;helmet:PBRMaterial;coat:PBRMaterial;}
/** The dark inside of an ordinary car under its glass: doors, floor, end walls and a dash. */
export function buildRoadTub(kit:CarKit,shape:CarShape,m:RoadCabinMaterials,back:number,shelf:boolean):void{
 const c=shape.design.canopy,L=shape.length,front=c.front*L-.03,end=c.end*L+.02,rows=[3,6,8][kit.grade]!;
 const profile=(z:number)=>{const b=shape.belt(z)-.008,top=shape.topAt(b,z)-.004,low=shape.sill(z)+.12;return[[b,top],[b-.05,top-.16],[b-.07,low+.02],[b-.16,low],[0,low]] as const;},n=4;
 kit.grid('cabin-floor-and-doors',m.cabin,rows,n*2,(u,v)=>{const z=back+(front-back)*v,k=u*n*2,side=k<n?-1:1,p=profile(z)[k<n?Math.round(k):Math.round(n*2-k)]!;return kit.local(side*p[0],p[1],z);},u=>new Vector3(u<.5?1:-1,.8,0));
 const wall=(z:number,facing:number)=>kit.grid('cabin-wall',m.cabin,1,6,(u,v)=>{const b=shape.belt(z)-.008,x=(2*u-1)*b,low=shape.sill(z)+.12;return kit.local(x,low+(shape.topAt(x,z)-.006-low)*v,z);},()=>new Vector3(0,0,facing));
 wall(front,-1);wall(back,1);
 // Behind the seats, under the rear screen.
 if(shelf&&back-end>.06)kit.grid('rear-shelf',m.cabin,2,6,(u,v)=>{const z=end+(back-end)*v,b=shape.belt(z)-.006,x=(2*u-1)*b;return kit.local(x,shape.topAt(x,z)-.008,z);},()=>Vector3.Up());
 const dash=c.header*L+(c.front-c.header)*L*.42,wide=shape.belt(dash)*2-.03,top=shape.topAt(.2,Math.min(front,dash+.25));
 kit.box('road-dash',[wide,.20,.34],[0,top-.10,dash+.10],m.cabin,{round:.06});
}
export function buildRoadSeats(kit:CarKit,m:RoadCabinMaterials,o:{eye:number;head:number;x:number;rows:number;/** Distance between two rows of seats. */pitch:number}):void{
 const {eye,head,x}=o,low=eye-.66;
 for(let row=0;row<o.rows;row++){
  const z=head-.10-row*o.pitch;
  for(const side of row===0?[-1,1]:[0]){
   const at=side===0?0:side*Math.abs(x),wide=side===0?Math.abs(x)*2+.46:.48;
   kit.box('road-seat-cushion',[wide,.16,.48],[at,low,z+.16],m.seat);kit.box('road-seat-back',[wide,.60,.13],[at,low+.33,z-.12],m.seat,{turn:[-.16,0,0]});
   for(const k of side===0?[-1,1]:[0])kit.box('road-headrest',[.25,.17,.09],[at+k*Math.abs(x),low+(row===0?.73:.62),z-(row===0?.19:.15)],m.seat,{turn:[-.10,0,0]});
  }
 }
}
/** A harnessed racer at the wheel, or beside the driver without one. */
export function buildRoadDriver(kit:CarKit,m:RoadCabinMaterials,o:{eye:number;head:number;x:number;wheel?:boolean;cap?:boolean}):void{
 const {eye,x}=o,z=o.head,start=kit.meshes.length;
 helmetShell(kit,x,eye,z,m.helmet,m.visor,m.cabin,m.coat);mountHelmet(kit,start,kit.local(x,eye-.13,z));kit.oval('road-restraint',[.29,.12,.21],[x,eye-.15,z-.02],m.cabin,{segments:2});
 kit.box('road-driver-body',[.42,.50,.23],[x,eye-.43,z-.05],m.coat,{round:.10,turn:[-.14,0,0]});
 if(o.wheel===false)return;
 const rim=o.head+.44,high=eye-.36,sides=[-1,1];
 for(const side of sides){
  kit.tube('road-harness',[kit.local(x+side*.11,eye-.22,z-.25),kit.local(x+side*.11,eye-.17,z),kit.local(x+side*.09,eye-.28,z+.055),kit.local(x+side*.05,eye-.54,z+.09)],.018,m.cabin,kit.root,4);
  kit.tube('road-leg',[kit.local(x+side*.10,eye-.53,z),kit.local(x+side*.12,eye-.49,z+.31),kit.local(x+side*.09,eye-.68,z+.62)],.062,m.coat,kit.root,4);
  kit.box('road-boot',[.10,.105,.18],[x+side*.09,eye-.69,z+.67],m.cabin);
  const shoulder=kit.local(x+side*.19,eye-.27,z-.04),elbow=kit.local(x+side*.25,eye-.50,z+.17),hand=kit.local(x+side*.185,high,rim);
  kit.tube('road-driver-arm',[shoulder,elbow],.046,m.coat);
  const lower=pivot(kit,'forearm',elbow),grip=pivot(kit,'grip',hand);
  kit.tube('road-forearm',[Vector3.Zero(),new Vector3(0,0,.33)],.041,m.coat,lower,5);
  kit.box('road-driver-hand',[.07,.085,.08],[0,0,0],m.cabin,{parent:grip});
 }
 steeringRim(kit,kit.local(x,high,rim),m.cabin,true);
}
