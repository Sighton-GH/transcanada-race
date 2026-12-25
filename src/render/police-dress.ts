import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {CarKit,Place} from './car-kit';
import type {RoadBuild,RoadMaterials} from './road-car';
import type {RoadCar} from './road-models';
import type {VehicleDefinition} from '../vehicles/types';

/** Number of the car on its roof and wings, by its kind. */
const NUMBERS:Record<string,string>={'police-sedan':'27','police-electric':'41','police-interceptor':'08'};
/**
 * What makes an ordinary car a Waypoint patrol car: white doors, a stripe with the invented force's name, numbers, a light bar
 * with blue and red lamps, a push bar and an aerial. No real force's colours, crest or lettering. Gives back the flashing lamps.
 */
export function dressPolice(kit:CarKit,def:VehicleDefinition,model:RoadCar,built:RoadBuild,m:RoadMaterials&{blue:PBRMaterial;red:PBRMaterial}):Mesh[]{
 const W=def.widthM,H=model.heightM,L=def.lengthM,simple=kit.grade===0,number=NUMBERS[def.id]??'12',{roof}=built,c=model.design.canopy;
 const belt=model.design.crest.find(([at])=>at===-.05)![1]-.05,rear=(model.doors.at(-1)!)*L,front=(c.front-.055)*L,axle=def.wheelbaseM*(1-def.frontWeightFraction);
 /** Letters that lie on the paint itself: dark on the white electric car. */const ink=def.id==='police-electric'?m.dark:m.white;
 for(const side of ['left','right'] as const){
  // White doors; the seams and handles lie over them.
  kit.panel('police-doors',m.white,side,[[rear+.015,.36],[front-.005,.36],[front-.02,belt],[rear+.015,belt]],.006,simple?4:20,simple?2:9);
  // A stripe that climbs from the front wing to the tail, a thin one beneath it.
  const line=(z:number,lift=0):Place=>[z,belt-.235+lift+Math.max(0,-z-.6)*.045],band=(low:number,high:number,mat:PBRMaterial,name:string)=>kit.patch(name,mat,side,simple?5:18,1,(u,v)=>{const z=-L*.455+(axle-.30+L*.455)*u;return line(z,low+(high-low)*v);},.009);
  band(0,.052,m.stripe??m.blue,'police-stripe');band(-.022,-.010,m.trim,'police-stripe');
  if(!simple){
   // The name in one bold line over both doors, under the stripe, where no handle cuts it: to be read from another lane.
   kit.word('police-name',m.dark,side,'WAYPOINT PATROL',[(front+rear)/2-.01,belt-.352],.118,.0125,.25);
   kit.word('police-number',ink,side,number,[-L*.385,belt-.12],.10,.0125,.17);
   // An invented sign: a waypoint, an arrowhead in a ring.
   const at:Place=[front-.17,belt-.115],k=.72;kit.patch('police-sign',m.dark,side,16,1,(u,v)=>{const a=u*Math.PI*2,r=.105*k*(.80+.20*v);return[at[0]+Math.sin(a)*r,at[1]+Math.cos(a)*r];},.0125);
   kit.patch('police-sign',m.stripe??m.blue,side,2,3,(u,v)=>[at[0]+(u-.5)*.115*k*v,at[1]+k*(.062-.125*v+(1-Math.abs(2*u-1))*.040*v)],.0125);
  }
 }
 if(!simple){
  kit.word('police-name',ink,'rear','WAYPOINT PATROL',[0,belt-.395],.072,.010,.24);
  // The number on the roof, for the helicopter.
  kit.word('police-roof-number',ink,'top',number,[0,roof.z-.95],.42,.006,.17);
 }
 // Light bar: a dark base on two feet, clear ends, blue and red lamps with bright cells inside.
 const y=H+.135,z=-.1,wide=W*.66,lamps:Mesh[]=[];
 kit.box('light-bar-base',[wide,.045,.27],[0,y-.052,z],m.plastic,{round:.015});for(const s of [-1,1])kit.box('light-bar-foot',[.05,.09,.20],[s*wide*.42,y-.095,z],m.plastic);
 for(const [s,mat,name] of [[-1,m.blue,'waypoint-blue-lamp'],[1,m.red,'waypoint-red-lamp']] as const){
  const lamp=kit.box(name,[wide*.455,.080,.245],[s*wide*.255,y+.008,z],mat,{round:.03});lamps.push(lamp);
  if(!simple)for(let i=0;i<4;i++)for(const e of [-1,1])kit.box('light-bar-cell',[wide*.085,.030,.006],[s*wide*(.085+i*.112),y+.010,z+e*.1235],m.led);
  // More of them in the grille and beside the rear plate.
  if(!simple){const p=kit.on('front',s*.20,model.design.crest.at(-3)![1]-.13,.02);if(p)lampAt(name+'-grille',mat,p);const q=kit.on('rear',s*.36,belt-.20,.012);if(q)lampAt(name+'-tail',mat,q);}
 }
 function lampAt(name:string,mat:PBRMaterial,p:Vector3){const lamp=kit.box(name,[.11,.030,.025],[p.x,p.y+kit.cog,p.z],mat,{round:.008});lamps.push(lamp);}
 kit.box('light-bar-middle',[wide*.05,.070,.22],[0,y+.004,z],m.gloss,{round:.02});
 for(const [x,at,high] of [[W*.18,-L*.20,.34],[-W*.12,-L*.24,.22]] as const)if(!simple)kit.tube('police-aerial',[kit.local(x,H*.93,at),kit.local(x,H+high*.72,at-.05)],.005,m.plastic,kit.root,3);
 // Spotlight at the driver's pillar.
 if(!simple){const s=-1,at=kit.local(s*(W*.5-.05),belt+.20,front-.10);kit.cylinder('police-spotlight',.12,.11,[at.x,at.y+kit.cog,at.z],m.gloss,{turn:[Math.PI/2,0,0],sides:10});kit.cylinder('police-spotlight-glass',.105,.012,[at.x,at.y+kit.cog,at.z+.058],m.trim,{turn:[Math.PI/2,0,0],sides:10});}
 // Push bar: two uprights with rubber faces and two tubes.
 const nose=L*.5+.035,fast=def.id==='police-interceptor';
 for(const s of [-1,1]){kit.box('push-bar-post',[.055,fast?.30:.42,.06],[s*.24,fast?.44:.48,nose],m.plastic,{round:.012});kit.box('push-bar-arm',[.04,.05,.16],[s*.24,.36,nose-.09],m.plastic);}
 for(const h of fast?[.38,.54]:[.36,.50,.64])kit.tube('push-bar-tube',[kit.local(-.40,h,nose-.03),kit.local(-.24,h,nose),kit.local(.24,h,nose),kit.local(.40,h,nose-.03)],.017,m.plastic,kit.root,simple?4:6);
 if(fast)kit.box('pursuit-boot-lip',[W*.74,.03,.14],[0,model.design.deck.find(([at])=>at===-.46)![1]+.028,-L*.468],m.gloss,{round:.012,turn:[.16,0,0]});
 return lamps;
}
