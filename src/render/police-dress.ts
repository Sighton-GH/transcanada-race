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
 * What makes an ordinary car an Aca Police patrol car: white doors, a stripe with the invented force's name, numbers, a light bar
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
   // The name in one bold line on the front door, under the stripe, where no handle cuts it: to be read from another lane.
   kit.word('police-name',m.dark,side,'ACA POLICE',[(front+model.doors[0]!*L)/2,belt-.352],.085,.0125,.18);
   kit.word('police-number',ink,side,number,[-L*.385,belt-.12],.10,.0125,.17);
   kit.word('police-sign',m.stripe??m.blue,side,'*',[(rear+model.doors[0]!*L)/2,belt-.37],.15,.0125,.11);
  }
 }
 if(!simple){
  kit.word('police-name',ink,'rear','ACA POLICE',[0,belt-.395],.072,.010,.24);
  // The number on the roof, for the helicopter.
  kit.word('police-roof-number',ink,'top',number,[0,roof.z-.95],.42,.006,.17);
 }
 const lamps=lightBar(kit,def,model,m);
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
/** Light bar: a dark base on two feet, clear ends, blue and red lamps with bright cells inside; more of them in the grille and beside the rear plate. */
function lightBar(kit:CarKit,def:VehicleDefinition,model:RoadCar,m:RoadMaterials&{blue:PBRMaterial;red:PBRMaterial}):Mesh[]{
 const W=def.widthM,H=model.heightM,simple=kit.grade===0,belt=model.design.crest.find(([at])=>at===-.05)![1]-.05;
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
 return lamps;
}
/**
 * The same van as an ambulance: a green band, its word on both sides and two back doors that open on a dark hold, because the
 * medics take their stretcher through them. Nothing of the police is on it.
 */
export function dressAmbulance(kit:CarKit,def:VehicleDefinition,model:RoadCar,m:RoadMaterials&{blue:PBRMaterial;red:PBRMaterial;stripe:PBRMaterial}):Mesh[]{
 const W=def.widthM,L=def.lengthM,simple=kit.grade===0;
 for(const side of ['left','right'] as const){
  kit.patch('aid-band',m.stripe,side,simple?5:18,1,(u,v)=>[-L*.455+L*.80*u,.86+.17*v],.008);
  if(!simple)kit.word('aid-name',m.stripe,side,'AMBULANCE',[-L*.17,1.62],.24,.012,.18);
 }
 if(!simple){
  // road-vehicles.ts swings the doors, each about its outer edge.
  kit.box('rear-opening',[W*.80,1.50,.04],[0,1.36,-L/2],m.dark);
  for(const s of [-1,1]){kit.box('rescue-door',[W*.40,1.54,.09],[s*W*.205,1.36,-L/2],m.paint,{round:.02});kit.box('rescue-door',[W*.26,.46,.10],[s*W*.205,1.76,-L/2],m.gloss);kit.box('rescue-door',[W*.40,.13,.096],[s*W*.205,.95,-L/2],m.stripe);}
 }
 return lightBar(kit,def,model,m);
}
