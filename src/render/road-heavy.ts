import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {CarKit,Place} from './car-kit';
import {gridSurface,joinSurfaces,type SurfaceData} from './car-surfaces';
import {hullSurface,type HullArch,type Section} from './road-hull';
import {lettering} from './line-letters';
import {buildRoadDriver} from './road-cabin';
import {buildRoadWheels,type RoadWheelStyle,type WheelSeat} from './road-wheels';
import {plateOf,type RoadBuild,type RoadMaterials} from './road-car';
import type {RoadHeavy} from './road-models';
import type {VehicleDefinition} from '../vehicles/types';

type P=readonly [x:number,y:number,z:number];
/** A cab's windows and what stands round them: metres, heights from the ground. */
interface House{/** Back wall, top edge of the windscreen, its foot. */back:number;header:number;front:number;belt:number;top:number;half:number;/** Half width at the roof. */roof:number;/** End of the side window behind the door. */door:number;eye:number;head:number;x:number;}

/** Trucks, trailers, coaches and motorhomes: original shapes with no maker's mark, 12 m (or a camper's 5.5 m) long like the size they collide with. */
import {tow} from '../trials/pack-5';
export function buildRoadHeavy(kit:CarKit,def:VehicleDefinition,model:RoadHeavy,m:RoadMaterials,level=5):RoadBuild{
 const {grade}=kit,simple=grade===0,R=def.wheelRadiusM,L=def.lengthM,E=L/2,[f0,r0]=[def.wheelbaseM*(1-def.frontWeightFraction),-def.wheelbaseM*def.frontWeightFraction],corner=simple?1:3;
 const panes:SurfaceData[]=[];let body!:Mesh,wheels!:RoadBuild['wheels'],roof={y:model.heightM,z:0,half:1};
 const hull=(name:string,mat:PBRMaterial,sections:readonly Section[],arches:readonly HullArch[]=[],updatable=false)=>{const data=hullSurface(sections,kit.cog,{corner,arches,steps:simple?5:9});return{mesh:kit.surface(name,data,mat,kit.root,updatable),data};};
 const box=(name:string,mat:PBRMaterial,size:P,at:P,round=0,turn?:P)=>kit.box(name,size,at,mat,{round,...(turn?{turn}:{})});
 const quad=(name:string,mat:PBRMaterial|null,a:P,b:P,c:P,d:P,out:P)=>{const p=[a,b,d,c].map(([x,y,z])=>kit.local(x,y,z)),data=gridSurface(1,1,(u,v)=>p[Math.round(v)*2+Math.round(u)]!,()=>new Vector3(...out));if(mat)return kit.surface(name,data,mat);panes.push(data);return null;};
 const lamps=(o:{x:number;y:number;z:number;wide?:number;high?:number;round?:boolean})=>{for(const s of [-1,1]){const w=o.wide??.30,h=o.high??.18;box('headlamp-housing',m.lens,[w+.05,h+.05,.05],[s*o.x,o.y,o.z-.012],.02);
  if(o.round){const lamp=kit.cylinder('headlamp-lens',h,.03,[s*o.x,o.y,o.z+.012],m.beam,{turn:[Math.PI/2,0,0],sides:simple?8:14});void lamp;}else box('headlamp-lens',m.beam,[w*.62,h*.80,.03],[s*(o.x-w*.10),o.y,o.z+.008],.01);
  box('turn-lamp',m.signals(s),[w*.18,h*.80,.03],[s*(o.x+w*.38),o.y,o.z+.006]);if(!simple)box('daytime-lamp',m.led,[w*.62,.014,.032],[s*(o.x-w*.10),o.y-h*.5+.004,o.z+.010]);}};
 const tails=(z:number,x:number,y:number,upright=false)=>{for(const s of [-1,1]){const size=(w:number,h:number):P=>upright?[h,w,.03]:[w,h,.03],at=(k:number):P=>upright?[s*x,y+k*.17,z-.010]:[s*(x-k*.17),y,z-.010];box('tail-lamp-housing',m.dark,upright?[.14,.56,.03]:[.56,.14,.03],[upright?s*x:s*(x-.0),y,z]);box('tail-lamp',m.tail,size(.15,.10),at(-1));box('rear-turn-lamp',m.signals(s),size(.13,.10),at(0));box('reversing-lamp',m.white,size(.13,.10),at(1));}};
 /** Small lamps along the top or the side, as every big vehicle here has them. */
 const markers=(mat:PBRMaterial,places:readonly P[])=>{if(simple)return;for(const at of places)box('marker-lamp',mat,[.09,.035,.035],at);};
 const plate=(side:'front'|'rear',at:P)=>{const s=side==='front'?1:-1;box('plate-frame',m.plastic,[.33,.17,.012],at);box('number-plate',m.plate,[.30,.145,.008],[at[0],at[1],at[2]+s*.006]);kit.plateLetters(side,plateOf(model.id),[at[0],at[1],at[2]+s*.0115],.30,.145,m.dark);};
 /** Rubber or plastic curved over a wheel. */
 const guard=(x:number,wide:number,z:number,mat:PBRMaterial,r=R+.09,from=.0,to=1)=>{for(const s of [-1,1]){const n=simple?4:12;for(const under of [0,1])kit.grid('mudguard',under?m.dark:mat,1,n,(u,v)=>{const a=(from+(to-from)*u)*Math.PI,k=r-(under?.012:0);return kit.local(s*(x+(v-.5)*wide),R+Math.sin(a)*k,z+Math.cos(a)*k);},u=>{const a=(from+(to-from)*u)*Math.PI;return new Vector3(0,Math.sin(a)*(under?-1:1),Math.cos(a)*(under?-1:1));});}};
 const mirrors=(x:number,y:number,z:number)=>{for(const s of [-1,1]){kit.tube('mirror-arm',[kit.local(s*(x-.08),y+.32,z-.04),kit.local(s*(x+.14),y+.30,z+.05),kit.local(s*(x+.14),y-.30,z+.05),kit.local(s*(x-.08),y-.30,z-.04)],.014,m.plastic,kit.root,3);box('mirror-housing',m.plastic,[.21,.42,.10],[s*(x+.16),y,z+.05],.035);box('mirror-glass',m.trim,[.17,.37,.006],[s*(x+.16),y,z-.002]);}};
 /** Windows, pillars, roof and inside of a cab over its lower body; `wall` closes it behind the driver. */
 const house=(h:House,paint:PBRMaterial,o:{wall?:boolean;roofTo?:number;roofHigh?:number;roofPaint?:PBRMaterial;sideGlass?:boolean}={})=>{
  const seal=.045,{back,header,front,belt,top,half,roof:up,door}=h,side=(x:number,y:number)=>x+(up-half)*(y-belt)/(top-belt),glassTop=top-.09,z=(y:number)=>front+(header-front)*(y-belt)/(top-belt);
  const glass=simple?m.glass:null;
  quad('windscreen',glass,[-side(half,belt)+seal,belt,front],[side(half,belt)-seal,belt,front],[side(half,glassTop)-seal,glassTop,z(glassTop)],[-side(half,glassTop)+seal,glassTop,z(glassTop)],[0,.4,1]);
  if(o.sideGlass!==false)for(const s of [-1,1])quad('side-window',glass,[s*side(half,belt),belt,front-.10],[s*side(half,belt),belt,door+.05],[s*side(half,glassTop),glassTop,door+.05],[s*side(half,glassTop),glassTop,z(glassTop)-.08],[s,.1,0]);
  // Pillars between them; the roof lies over all.
  for(const s of [-1,1]){
   kit.tube('windscreen-pillar',[kit.local(s*(side(half,belt)-.02),belt-.03,front-.045),kit.local(s*(side(half,top)-.03),top-.03,z(top-.03)-.045)],.052,paint,kit.root,simple?4:6);
   quad('door-pillar',paint,[s*side(half,belt),belt-.02,door+.05],[s*side(half,belt),belt-.02,back],[s*side(half,top),top-.02,back],[s*side(half,top),top-.02,door+.05],[s,.1,0]);
   quad('window-seal',m.gloss,[s*(side(half,belt)+.004),belt-.012,front-.09],[s*(side(half,belt)+.004),belt-.012,door+.02],[s*(side(half,belt)+.004),belt+.018,door+.02],[s*(side(half,belt)+.004),belt+.018,front-.09],[s,0,0]);
  }
  const rt=o.roofTo??back,rh=o.roofHigh??.10,rm=o.roofPaint??paint;hull('cab-roof',rm,[{z:rt,half:up+.005,low:top-.10,top:top+rh*.9,round:.07,edge:true},{z:header-.35,half:up+.005,low:top-.10,top:top+rh,round:.09},{z:header+.02,half:up,low:top-.10,top:top+.035,round:.05},{z:header+.10,half:up-.03,low:top-.085,top:top-.02,round:.03}]);
  if(o.wall!==false)quad('cab-back',paint,[-half,belt-.02,back],[half,belt-.02,back],[up,top,back],[-up,top,back],[0,0,-1]);
  if(simple)return;
  // Dark inside: floor at the foot of the windows, back wall, dash, seats and whoever drives.
  quad('cab-floor',m.cabin,[-half+.02,belt-.012,back+.03],[half-.02,belt-.012,back+.03],[half-.02,belt-.012,front-.04],[-half+.02,belt-.012,front-.04],[0,1,0]);
  quad('cab-lining',m.cabin,[-half,belt-.02,back+.03],[half,belt-.02,back+.03],[up,top,back+.03],[-up,top,back+.03],[0,0,1]);quad('cab-ceiling',m.cabin,[-up,top-.105,back],[up,top-.105,back],[up,top-.105,header],[-up,top-.105,header],[0,-1,0]);
  for(const s of [-1,1]){quad('cab-lining',m.cabin,[s*(side(half,belt)-.01),belt-.02,door+.05],[s*(side(half,belt)-.01),belt-.02,back],[s*(side(half,top)-.01),top,back],[s*(side(half,top)-.01),top,door+.05],[-s,0,0]);box('cab-seat',m.seat,[.50,.72,.14],[s*Math.abs(h.x),h.eye-.42,h.head-.24],0,[-.10,0,0]);box('road-headrest',m.seat,[.26,.18,.10],[s*Math.abs(h.x),h.eye+.02,h.head-.25]);}
  box('cab-dash',m.cabin,[half*1.9,.16,.36],[0,belt+.03,front-.30],.05);
  buildRoadDriver(kit,m,{eye:h.eye,head:h.head,x:h.x,cap:true});
  for(const s of [-.5,.12])kit.tube('wiper',[kit.local(s*half,belt+.03,front+.012),kit.local((s+.55)*half,belt+.10,z(belt+.10)+.014)],.008,m.plastic,kit.root,3);
 };
 const grille=(x:number,low:number,high:number,z:number,bars:number,mat=m.trim,upright=false)=>{box('grille-frame',mat,[x*2+.08,high-low+.08,.03],[0,(low+high)/2,z-.005],.012);box('grille',m.dark,[x*2,high-low,.03],[0,(low+high)/2,z+.004]);if(!simple)for(let i=0;i<bars;i++){const t=(i+.5)/bars;if(upright)box('grille-bar',mat,[.018,high-low-.012,.022],[x*(2*t-1),(low+high)/2,z+.018]);else box('grille-bar',mat,[x*2-.012,.022,.022],[0,low+(high-low)*t,z+.018]);}};
 const handle=(x:number,y:number,z:number)=>{if(!simple)for(const s of [-1,1])box('door-handle',m.plastic,[.03,.035,.17],[s*x,y,z]);};
 /** Vertical seams of a door on both sides of a body whose skin the kit knows. */
 const seams=(paths:readonly (readonly Place[])[],width=.010)=>{if(simple)return;for(const side of ['left','right'] as const)for(const path of paths)kit.seam('door-shutline',m.dark,side,path,width,.003,2);};
 const panel=(name:string,mat:PBRMaterial,side:'left'|'right'|'front'|'rear',z0:number,z1:number,y0:number,y1:number,lift=.006,n=simple?1:3)=>kit.panel(name,mat,side,[[z0,y0],[z1,y0],[z1,y1],[z0,y1]],lift,n,1);
 const both=(name:string,mat:PBRMaterial,z0:number,z1:number,y0:number,y1:number,lift?:number,n?:number)=>{for(const side of ['left','right'] as const)panel(name,mat,side,z0,z1,y0,y1,lift,n);};
 const seats=(list:readonly (readonly [z:number,axle:0|1,dual?:boolean])[]):WheelSeat[]=>{const seen=new Set<number>();return list.flatMap(([z,axle,dual])=>{const first=!seen.has(axle);seen.add(axle);return[-1,1].map((s,i)=>({x:s*def.trackM/2,z,as:(axle*2+i) as 0|1|2|3,front:axle===0,dual:!!dual,first}));});};
 /** The four corners the physics knows come first, in its order; further axles follow. */
 const roll=(list:readonly (readonly [z:number,axle:0|1,dual?:boolean])[],style:RoadWheelStyle='truck',width=.29)=>{const all=seats(list) as (WheelSeat&{first:boolean})[],order=[...all.filter(s=>s.first),...all.filter(s=>!s.first)];wheels=buildRoadWheels(kit,R,width,order,style,m);};
 if(def.id.startsWith('aid-')&&tow!=='now'){
  const fire=def.id==='aid-fire',recovery=def.id==='aid-tow',W=def.widthM,H=def.heightM;
  const cab=fire?2.95:2.32,z=E-cab/2,back=L-cab-.1,h=fire?H-.12:2.55;
  roll([[f0,0],[r0,1,true]]);
  body=box('response-chassis',m.plastic,[W-.36,.33,L-.12],[0,.72,0],.05);
  box('crew-cab',m.paint,[W-.08,h-1,E-(E-cab)],[0,(h+1)/2,z],.13);
  box('windscreen',m.glass,[W-.26,.81,.08],[0,h-.61,E-.03],.035,[-.09,0,0]);
  box('intake',m.dark,[W*.55,.38,.06],[0,1.26,E]);
  box('front-bumper',m.trim,[W,.21,.16],[0,.81,E]);
  if(recovery){
   box('tilting-bed',m.trim,[W,.16,back],[0,1.15,-cab/2]);
   box('winch',m.dark,[1,.55,.4],[0,1.42,E-cab-.34]);
   if(tow==='b')box('wheel-yoke',m.marker,[2.2,.18,1.8],[0,.23,-E-.8]);
  }else{
   box('equipment-bay',m.paint,[W,H-1.04,back-.12],[0,(H+1.04)/2,-cab/2+.06],.065);
   box('rear-opening',m.dark,[W-.12,H-1.18,.04],[0,(H+1.06)/2,-E+.1]);
  }
  for(const side of [-1,1]){
   box('crew-window',m.glass,[.035,.73,cab-.36],[side*(W/2-.04),h-.62,z]);
   box('signal',m.signals(side),[.17,.15,.08],[side*(W/2-.12),1.49,E]);
   box('running-light',m.led,[.43,.045,.08],[side*(W/2-.32),1.36,E]);
   box('headlamp',m.beam,[.42,.17,.09],[side*(W/2-.32),1.23,E]);
   box('stop',m.tail,[.28,.17,.09],[side*(W/2-.24),.86,-E]);
   if(!recovery){
    box('rescue-door',m.white,[W/2-.065,H-1.18,.09],[side*W/4,(H+1.06)/2,-E]);
    box('diagonal-band',fire?m.white:m.marker,[.03,.21,back-.22],[side*W/2,1.73,-cab/2]);
   }
   if(simple)continue;
   box('mirror',m.gloss,[.15,.4,.19],[side*(W/2+.13),h-.6,E-.34]);
   box('running-board',m.trim,[.32,.09,1.05],[side*(W/2-.08),.63,E-cab+.52]);
   box('door-pull',m.dark,[.04,.06,.24],[side*(W/2-.03),1.52,E-cab+.34]);
   if(fire)for(let i=0;i<4;i++){
    const at=-E+.85+i*1.42;
    box('shutter',m.trim,[.04,1.15,1.32],[side*W/2,2.42,at]);
    if(level>=4)for(let j=0;j<8;j++)box('locker-slat',m.plastic,[.05,.015,1.29],[side*W/2,1.96+j*.13,at]);
   }
   if(level>=4&&fire)for(let i=0;i<5;i++){
    const hose=[];
    for(let j=0;j<=20;j++)hose.push(kit.local(side*(.77+i*.06),H+.1+.09*Math.sin(j*Math.PI/10),-1.5+2.6*Math.cos(j*Math.PI/10)));
    kit.tube('hose',hose,.037,m.marker,kit.root,6);
   }
  }
  name(fire?'EMBER':recovery?'RIDGE':'AURA',1.31,.18,E-1.7);
  return {body,glass:null,wheels,roof:{y:h,z,half:W/2},eye:kit.local(-.52,h-.6,z)};
 }
 const rails=(from:number,to:number,y=.86)=>{for(const s of [-1,1])box('frame-rail',m.dark,[.09,.24,to-from],[s*.42,y,(from+to)/2]);};
 const axleTube=(z:number)=>{if(!simple)kit.cylinder('axle',.16,def.trackM-.3,[0,R,z],m.dark,{turn:[0,0,Math.PI/2],sides:8});};
 const flap=(z:number,x:number)=>{for(const s of [-1,1])box('mud-flap',m.rubber,[.58,.52,.014],[s*x,.42,z]);};

 /** A bonneted tractor with its sleeper, nose at the front of the vehicle. */
 const tractor=(paint:PBRMaterial)=>{
  const steer=E-1.17;rails(.0,4.3);
  hull('tractor-bonnet',paint,[{z:4.02,half:.84,low:1.0,top:2.03,round:.20,roof:.76,edge:true},{z:4.9,half:.80,low:1.0,top:1.93,round:.22,roof:.68},{z:5.62,half:.70,low:1.0,top:1.80,round:.24,roof:.56},{z:5.84,half:.63,low:1.02,top:1.70,round:.24,roof:.50}]);
  grille(.46,.88,1.58,5.84,9,m.trim,true);
  // Wings over the steering wheels, with the lamps in their fronts.
  guard(.985,.46,steer,paint,R+.13,-.02,.80);
  lamps({x:.97,y:1.02,z:steer+R+.17,wide:.38,high:.23});
  hull('tractor-bumper',m.trim,[{z:5.72,half:1.20,low:.42,top:.80,round:.05,edge:true},{z:5.93,half:1.17,low:.42,top:.80,round:.06},{z:6.0,half:1.02,low:.45,top:.77,round:.08}]);if(!simple)for(const s of [-1,1])box('bumper-lamp',m.beam,[.16,.08,.02],[s*.66,.60,5.985],.01);
  plate('front',[0,.60,6.0]);
  // Cab and sleeper.
  const lower=hull('sculpted-body',paint,[{z:2.35,half:1.13,low:.98,top:3.10,round:.10,edge:true},{z:3.02,half:1.13,low:.98,top:3.10,round:.10,edge:true}],[],true);body=lower.mesh;
  const cab=hull('cab-lower',paint,[{z:3.02,half:1.10,low:.98,top:1.98,round:.02,edge:true},{z:3.95,half:1.08,low:.98,top:1.98,round:.03},{z:4.10,half:1.0,low:1.0,top:1.98,round:.05}]);
  house({back:3.0,header:3.72,front:4.10,belt:1.97,top:2.92,half:1.07,roof:.98,door:3.10,eye:2.42,head:3.36,x:-.50},paint,{wall:false,roofTo:2.95,roofHigh:.14});
  // Wind deflector up to the height of what is behind.
  if(model.body==='semi-box')hull('roof-fairing',paint,[{z:2.35,half:1.10,low:3.02,top:3.86,round:.22,edge:true},{z:2.95,half:1.06,low:3.02,top:3.66,round:.26},{z:3.45,half:.94,low:3.00,top:3.10,round:.08}]);
  kit.onSkin(joinSurfaces([cab.data,lower.data]));seams([[[3.94,1.96],[3.94,1.03]],[[3.10,1.96],[3.10,1.03]]]);handle(1.105,1.86,3.20);both('sleeper-window',m.lens,2.62,2.86,2.15,2.55);
  for(const s of [-1,1]){
   box('entry-step',m.trim,[.26,.05,.78],[s*1.06,.72,3.45]);box('entry-step',m.trim,[.24,.05,.78],[s*1.06,.44,3.45]);kit.cylinder('fuel-tank',.60,1.05,[s*.92,.68,2.42],m.trim,{turn:[Math.PI/2,0,0],sides:simple?10:18});
   if(!simple){for(const z of [2.12,2.72])kit.cylinder('tank-strap',.615,.05,[s*.92,.68,z],m.dark,{turn:[Math.PI/2,0,0],sides:18});kit.tube('exhaust-stack',[kit.local(s*1.0,1.0,2.24),kit.local(s*1.0,3.55,2.24),kit.local(s*1.0,3.72,2.16)],.062,m.trim,kit.root,8);}
  }
  mirrors(1.10,2.38,3.98);markers(m.marker,[-.72,-.36,0,.36,.72].map(x=>[x,3.075,3.70] as const));
  return{steer,drive:[1.42,.12] as const};
 };
 const trailerWheels=[-4.12,-5.37] as const;
 const trailerUnder=(from:number,floor:number)=>{for(const s of [-1,1])box('trailer-rail',m.dark,[.10,.20,from+5.9],[s*.46,floor-.10,(from-5.9)/2]);
  if(!simple){for(const s of [-1,1]){box('landing-leg',m.dark,[.10,floor-.42,.10],[s*.75,(floor+.36)/2,-.95]);box('landing-foot',m.dark,[.22,.04,.22],[s*.75,.30,-.95]);}for(const z of [-3.6,-4.75])box('trailer-suspension',m.dark,[1.3,.12,.14],[0,.78,z]);}
  for(const s of [-1,1])box('underrun-post',m.dark,[.08,floor-.52,.06],[s*.45,(floor+.52)/2-.03,-5.88]);box('underrun-bar',m.trim,[2.30,.11,.08],[0,.52,-5.90]);flap(-5.93+.02,.98);};
 const semi=()=>{const {steer,drive}=tractor(m.paint);guard(def.trackM/2-.14,.62,drive[0],m.plastic,R+.07,.06,.94);if(!simple)guard(def.trackM/2-.14,.62,drive[1],m.plastic,R+.07,.06,.94);kit.cylinder('fifth-wheel',.95,.08,[0,1.06,.80],m.dark,{sides:simple?8:16});for(const z of [...drive,...trailerWheels])axleTube(z);roll([[steer,0],[drive[0],1,true],[drive[1],1,true],[trailerWheels[0],1,true],[trailerWheels[1],1,true]]);};

 switch(model.body){
  case 'box-truck':{
   rails(-5.6,5.2);const box0=-5.975,box1=3.36,low=1.16,high=3.78;
   const cab=hull('sculpted-body',m.paint,[{z:3.52,half:1.13,low:.62,top:1.90,round:.03,edge:true},{z:5.70,half:1.13,low:.60,top:1.90,round:.03},{z:5.90,half:1.06,low:.62,top:1.90,round:.04},{z:5.97,half:.98,low:.66,top:1.86,round:.05}],[{z:f0,y:R,r:R+.13}],true);body=cab.mesh;
   house({back:3.55,header:5.46,front:5.93,belt:1.89,top:2.82,half:1.10,roof:1.00,door:4.55,eye:2.32,head:5.02,x:-.52},m.paint,{roofHigh:.12});
   hull('cab-fairing',m.paint,[{z:3.60,half:1.02,low:2.84,top:3.66,round:.20,edge:true},{z:4.30,half:1.0,low:2.84,top:3.42,round:.25},{z:5.05,half:.90,low:2.84,top:2.95,round:.05}]);
   kit.onSkin(cab.data);seams([[[5.60,1.86],[5.62,.70]],[[4.62,1.86],[4.62,1.10],[4.72,.90]]]);handle(1.14,1.72,4.76);
   grille(.62,1.12,1.52,5.965,3);lamps({x:.78,y:.93,z:5.975,wide:.40,high:.21});hull('truck-bumper',m.plastic,[{z:5.80,half:1.14,low:.40,top:.72,round:.05,edge:true},{z:6.0,half:1.02,low:.42,top:.70,round:.07}]);plate('front',[0,.56,6.0]);
   hull('freight-box',m.white,[{z:box0,half:1.265,low,top:high,round:.03,edge:true},{z:box1,half:1.265,low,top:high,round:.05,edge:true}]);
   for(const s of [-1,1]){box('freight-rail',m.trim,[.03,.10,box1-box0-.02],[s*1.268,low+.05,(box0+box1)/2]);box('freight-rail',m.trim,[.03,.06,box1-box0-.02],[s*1.262,high-.05,(box0+box1)/2]);box('freight-stripe',m.paint,[.008,.34,box1-box0-.5],[s*1.268,1.72,(box0+box1)/2]);
    if(!simple){for(let z=box0+.62;z<box1-.2;z+=.62)box('freight-rib',m.white,[.022,high-low-.18,.035],[s*1.268,(low+high)/2,z]);box('side-guard',m.dark,[.04,.10,3.6],[s*1.10,.82,.85]);box('side-guard',m.dark,[.04,.10,3.6],[s*1.10,.56,.85]);kit.cylinder('fuel-tank',.50,.9,[s*.86,.74,2.45],m.trim,{turn:[Math.PI/2,0,0],sides:14});}}
   freightDoors(box0,low,high);name('BIRCH AND SONS',2.62,.46,box0+.8);guard(def.trackM/2-.14,.62,r0,m.plastic,R+.07,.05,.95);flap(r0-R-.26,.98);tails(box0,.80,.90);box('rear-frame',m.dark,[2.3,.14,.06],[0,1.04,box0+.05]);box('underrun-bar',m.trim,[2.2,.10,.07],[0,.55,-5.86]);for(const s of [-1,1])box('underrun-post',m.dark,[.08,.5,.06],[s*.45,.80,-5.86]);plate('rear',[0,.80,-5.915]);
   mirrors(1.12,2.36,5.62);axleTube(f0);axleTube(r0);roll([[f0,0],[r0,1,true]]);markers(m.marker,[-.7,0,.7].map(x=>[x,high+.012,box1-.05] as const));markers(m.tail,[-.7,-.0,.7].map(x=>[x,high+.012,box0+.05] as const));roof={y:2.92,z:5,half:1};break;}
  case 'semi-box':{semi();const low=1.14,high=3.92,z0=-5.94,z1=2.02;
   hull('trailer-box',m.white,[{z:z0,half:1.27,low,top:high,round:.03,edge:true},{z:z1-.12,half:1.27,low,top:high,round:.05},{z:z1,half:1.16,low,top:high-.05,round:.08}]);trailerUnder(1.9,low);
   for(const s of [-1,1]){box('trailer-rail-low',m.trim,[.03,.12,z1-z0-.16],[s*1.272,low+.06,(z0+z1)/2-.06]);box('trailer-rail-high',m.trim,[.03,.07,z1-z0-.16],[s*1.266,high-.05,(z0+z1)/2-.06]);if(!simple){for(let z=z0+.4;z<z1-.3;z+=.41)box('trailer-post',m.white,[.018,high-low-.24,.045],[s*1.272,(low+high)/2,z]);
    box('side-skirt',m.white,[.02,.62,3.1],[s*1.20,.80,-1.95],0,[0,0,s*.05]);for(let i=0;i<8;i++)box('reflector-tape',i%2?m.white:m.tail,[.004,.05,.26],[s*1.289,low+.06,z0+.5+i*1.0]);}}
   freightDoors(z0,low,high);tails(z0,.86,low-.16);name('HARROW LAKE FREIGHT',2.72,.44,z0+.6);plate('rear',[-.42,low-.17,z0]);markers(m.marker,[-.9,.9].map(x=>[x,high+.01,z1-.15] as const));markers(m.tail,[-.16,0,.16].map(x=>[x,high+.012,z0+.04] as const));roof={y:3.06,z:3.4,half:.98};break;}
  case 'semi-tank':{semi();const y=2.24,r=1.02,z0=-5.75,z1=1.95,n=simple?10:20;
   const rings:readonly (readonly [number,number])[]=[[z0-.12,.02],[z0-.09,.50],[z0,.86],[z0+.14,1],[z1-.14,1],[z1,.86],[z1+.09,.50],[z1+.12,.02]];
   kit.grid('tank-shell',m.alloy,rings.length-1,n,(u,v)=>{const [z,k]=rings[Math.round(v*(rings.length-1))]!,a=u*Math.PI*2;return kit.local(Math.sin(a)*r*1.12*k,y+Math.cos(a)*r*.93*k,z);},(u,v)=>{const a=u*Math.PI*2;return new Vector3(Math.sin(a),Math.cos(a),v<.3?-.6:v>.7?.6:0);});
   if(!simple)for(const z of [-4.6,-2.75,-.9,.95])kit.cylinder('tank-band',1,.07,[0,y,z],m.trim,{turn:[Math.PI/2,0,0],sides:n}).scaling.set(r*2.27,1,r*1.885);
   box('tank-walkway',m.dark,[.44,.03,6.4],[0,y+r*.935,-1.9]);if(!simple){for(const z of [-3.6,-1.8,0])kit.cylinder('tank-hatch',.50,.12,[0,y+r*.96,z],m.trim,{sides:14});for(const s of [-1,1])kit.tube('tank-ladder',[kit.local(s*.18,.95,z0-.16),kit.local(s*.18,2.9,z0-.20),kit.local(s*.18,y+r*.98,z0+.35)],.018,m.trim,kit.root,4);for(let i=0;i<6;i++)box('tank-rung',m.trim,[.36,.022,.022],[0,1.05+i*.33,z0-.175]);box('hose-box',m.white,[.34,.30,3.0],[1.02,.96,-1.8],.03);box('hose-box',m.white,[.34,.30,3.0],[-1.02,.96,-1.8],.03);}
   for(const s of [-1,1])box('tank-stripe',m.paint,[.012,.30,6.9],[s*r*1.124,y+.02,-1.9],0);trailerUnder(1.8,1.20);tails(-5.86,.84,.98);box('tank-rear-frame',m.dark,[2.3,.18,.08],[0,.98,-5.80]);plate('rear',[0,.98,-5.85]);if(!simple)for(const z of trailerWheels)guard(def.trackM/2-.14,.62,z,m.trim,R+.07,.06,.94);roof={y:3.06,z:3.4,half:.98};break;}
  case 'semi-lumber':{semi();const deck=1.30,z0=-5.94,z1=2.05;box('trailer-deck',m.dark,[2.54,.16,z1-z0],[0,deck-.08,(z0+z1)/2]);box('trailer-deck-edge',m.paint,[2.56,.09,z1-z0+.014],[0,deck-.09,(z0+z1)/2]);trailerUnder(1.9,deck-.12);box('head-board',m.trim,[2.46,1.25,.08],[0,deck+.62,z1-.05]);
   // Wrapped and strapped bundles of sawn timber.
   const wood=kit.material('timber','#a98455',0,.85);for(let i=0;i<3;i++)for(const s of [-1,1])for(const row of [0,1]){const z=1.86-1.25-i*2.55,y=deck+.12+row*.82+.36;box('timber-bundle',wood,[1.17,.72,2.44],[s*.605,y,z]);if(!simple){for(let k=1;k<5;k++)for(const e of [-1,1])box('timber-gap',m.dark,[1.175,.010,.004],[s*.605,y-.36+k*.144,z+e*1.221]);for(let k=1;k<5;k++)box('timber-gap',m.dark,[.004,.010,2.44],[s*1.191,y-.36+k*.144,z]);for(const k of [-.9,.9])box('timber-bearer',m.dark,[1.1,.08,.09],[s*.605,y-.40,z+k]);}}
   if(!simple)for(let i=0;i<6;i++){const z=1.3-i*1.27,y=deck+.12+.82+.725;box('load-strap',m.plastic,[2.40,.010,.075],[0,y,z]);for(const s of [-1,1])box('load-strap',m.plastic,[.010,y-deck+.05,.075],[s*1.200,(y+deck)/2,z]);}
   tails(z0,.86,deck-.24);box('tank-rear-frame',m.dark,[2.3,.18,.06],[0,deck-.24,z0+.04]);plate('rear',[0,deck-.24,z0]);roof={y:3.06,z:3.4,half:.98};break;}
  case 'coach':case 'motorhome':{
   const coach=model.body==='coach',top=model.heightM-(coach?.16:.22),H=1.275,belt=coach?1.42:1.36,tag=coach?r0-1.32:null,arches=[{z:f0,y:R,r:R+.10},{z:r0,y:R,r:R+.10},...(tag===null?[]:[{z:tag,y:R,r:R+.10}])];
   // One body up to the windscreen's foot, and over it the upper half that ends behind the driver.
   const face=5.72,lower=hull('sculpted-body',m.paint,[{z:-E+.02,half:H-.05,low:.44,top:belt,round:.02,edge:true},{z:-E+.12,half:H,low:.36,top:belt,round:.02},{z:4.9,half:H,low:.34,top:belt,round:.02},{z:face,half:H-.03,low:.36,top:belt,round:.03},{z:face+.18,half:H-.12,low:.40,top:belt-.01,round:.05},{z:E-.03,half:H-.30,low:.46,top:belt-.04,round:.08}],arches,true);body=lower.mesh;
   const wall=coach?4.52:4.40,upper=hull('coach-upper',coach?m.paint:m.white,[{z:-E+.03,half:H-.05,low:belt-.02,top:top-.05,round:.20,edge:true},{z:-E+.14,half:H,low:belt-.02,top,round:.22},{z:wall,half:H,low:belt-.02,top,round:.22,edge:true}]);
   house({back:wall-.02,header:coach?5.36:5.44,front:E-.09,belt,top:top-.17,half:H-.035,roof:H-.06,door:wall+.06,eye:coach?2.06:1.98,head:5.02,x:-.62},coach?m.paint:m.white,{wall:false,roofTo:wall-.02,roofHigh:.16});
   kit.onSkin(joinSurfaces([lower.data,upper.data]));
   if(coach){// A dark band of windows with thin posts, luggage doors below.
    both('side-windows',m.lens,-5.55,wall-.04,1.52,2.62,.006,simple?1:6);if(!simple)for(let i=1;i<7;i++){const z=-5.55+i*(wall+5.5)/7;both('window-post',m.gloss,z-.018,z+.018,1.52,2.62,.012,1);}
    seams([[[2.9,1.28],[2.9,.50],[-1.35,.50],[-1.35,1.28],[2.9,1.28]],[[1.48,1.28],[1.48,.50]],[[.06,1.28],[.06,.50]]],.012);both('coach-stripe',m.trim,-5.7,4.9,1.33,1.38,.006,simple?1:6);panel('coach-door',m.lens,'right',4.60,5.42,.62,1.36,.008);
    kit.panel('rear-window',m.lens,'rear',[[-.86,1.95],[.86,1.95],[.80,2.72],[-.80,2.72]],.008,4,1);kit.panel('engine-door',m.dark,'rear',[[-.70,.78],[.70,.78],[.70,1.20],[-.70,1.20]],.008,4,1);if(!simple)for(let i=0;i<5;i++)box('engine-louvre',m.plastic,[1.38,.03,.02],[0,.83+i*.08,-E+.004]);
    for(const z of [-3.4,.6])box('roof-unit',m.white,[1.5,.16,1.7],[0,top+.06,z],.06);tails(-E+.02,1.05,1.45,true);
   }else{// Square windows, awning, stripes, slide-out and a ladder.
    for(const [a,b,lo,hi] of [[2.7,4.0,1.72,2.52],[.55,1.75,1.72,2.52],[-1.5,-.5,1.95,2.52],[-4.9,-3.6,1.72,2.52]] as const){both('motorhome-window-frame',m.gloss,a-.04,b+.04,lo-.04,hi+.04,.006,1);both('motorhome-window',m.lens,a,b,lo,hi,.012,1);}
    both('motorhome-stripe',m.paint,-5.8,4.36,1.50,1.60,.007,simple?1:4);both('motorhome-stripe',m.trim,-5.8,4.36,1.42,1.455,.007,simple?1:4);seams([[[2.4,1.30],[2.4,.48],[-1.3,.48],[-1.3,1.30],[2.4,1.30]],[[.55,1.30],[.55,.48]]],.012);
    if(!simple)kit.seam('door-shutline',m.dark,'right',[[2.55,2.62],[2.55,.62],[1.86,.62],[1.86,2.62],[2.55,2.62]],.014,.004,4);
    kit.cylinder('rolled-awning',.15,4.6,[1.315,top-.30,-.6],m.white,{turn:[Math.PI/2,0,0],sides:simple?6:12});for(const z of [-3.9,-.4,2.6])box('roof-unit',m.white,[.78,.20,.95],[0,top+.08,z],.06);kit.panel('rear-window',m.lens,'rear',[[-.55,1.95],[.55,1.95],[.55,2.45],[-.55,2.45]],.008,2,1);
    if(!simple){for(const s of [-1,1])kit.tube('rear-ladder',[kit.local(.78+s*.18,.9,-E-.03),kit.local(.78+s*.18,top+.02,-E-.03),kit.local(.78+s*.18,top+.06,-E+.3)],.016,m.trim,kit.root,4);for(let i=0;i<7;i++)box('ladder-rung',m.trim,[.36,.022,.022],[.78,1.0+i*.32,-E-.03]);}tails(-E+.02,1.06,1.12,true);
   }
   lamps({x:.86,y:.86,z:E-.055,wide:.36,high:.17});grille(.48,.62,.92,E-.03,2,m.plastic);box('coach-bumper',m.plastic,[2.1,.20,.10],[0,.48,E-.055],.04);plate('front',[0,.50,E]);plate('rear',[0,.68,-E+.01]);box('rear-bumper',m.plastic,[2.40,.22,.10],[0,.46,-E+.05],.04);
   mirrors(H+.02,2.35,5.75);for(const z of [f0,r0,...(tag===null?[]:[tag])])wellAt(z,H);markers(m.marker,[-.8,-.15,0,.15,.8].map(x=>[x,top+.005,5.30] as const));markers(m.tail,[-.8,0,.8].map(x=>[x,top-.03,-E+.03] as const));
   roll([[f0,0],[r0,1,true],...(tag===null?[]:[[tag,1] as const])]);roof={y:top,z:5,half:H};break;}
  case 'cabover-camper':{
   // A van's nose and doors under a coach-built living part that reaches out over the cab.
   const W=def.widthM/2,zf=f0;
   const cab=hull('sculpted-body',m.white,[{z:.98,half:W-.06,low:.42,top:1.25,round:.03,edge:true},{z:1.75,half:W-.05,low:.42,top:1.24,round:.05},{z:2.05,half:W-.07,low:.42,top:1.18,round:.09},{z:2.52,half:W-.13,low:.44,top:1.04,round:.14},{z:2.70,half:W-.25,low:.48,top:.90,round:.16}],[{z:zf,y:R,r:R+.075}],true);body=cab.mesh;
   house({back:1.0,header:1.55,front:2.02,belt:1.21,top:1.93,half:W-.085,roof:W-.17,door:1.06,eye:1.63,head:1.35,x:-.40},m.white,{wall:false,roofHigh:.03});
   kit.onSkin(cab.data);seams([[[1.88,1.17],[1.90,.80]],[[1.03,1.19],[1.03,.50]]],.008);handle(W-.045,1.06,1.18);
   const rear=-E+.02,coachwork=hull('camper-body',m.white,[{z:rear,half:W,low:.50,top:2.90,round:.10,edge:true},{z:.98,half:W,low:.50,top:2.95,round:.10,edge:true}],[{z:r0,y:R,r:R+.10}]);
   hull('camper-nose',m.white,[{z:.98,half:W,low:1.98,top:2.95,round:.10,under:.05,edge:true},{z:1.85,half:W-.02,low:2.0,top:2.88,round:.16,under:.08},{z:2.12,half:W-.10,low:2.12,top:2.62,round:.22,under:.16}]);
   kit.onSkin(coachwork.data);both('camper-stripe',m.paint,rear+.06,.92,1.18,1.32,.006,simple?1:3);both('camper-stripe',m.trim,rear+.06,.92,1.10,1.135,.006,simple?1:3);both('camper-window',m.lens,-.55,.55,1.62,2.22,.008,1);both('camper-window',m.lens,-2.35,-1.65,1.62,2.22,.008,1);kit.panel('rear-window',m.lens,'rear',[[-.55,1.65],[.55,1.65],[.55,2.25],[-.55,2.25]],.008,2,1);
   if(!simple){kit.seam('door-shutline',m.dark,'right',[[-.75,2.42],[-.75,.60],[-1.36,.60],[-1.36,2.42],[-.75,2.42]],.012,.004,4);both('camper-window',m.lens,1.2,1.7,2.28,2.66,.008,1);}
   kit.cylinder('rolled-awning',.12,3.0,[W+.03,2.66,-.75],m.white,{turn:[Math.PI/2,0,0],sides:simple?6:10});box('roof-unit',m.white,[.70,.18,.85],[0,3.0,-.8],.05);
   grille(.42,.74,.87,2.705,2,m.plastic);lamps({x:.62,y:.81,z:2.71,wide:.24,high:.16});box('camper-bumper',m.plastic,[1.76,.20,.12],[0,.52,2.68],.05);plate('front',[0,.53,2.745]);tails(rear,.84,.92,true);box('rear-bumper',m.plastic,[1.98,.16,.10],[0,.50,rear+.01],.03);plate('rear',[0,.80,rear-.01]);mirrors(W-.04,1.50,1.86);
   for(const z of [zf,r0])wellAt(z,W-.03);roll([[zf,0],[r0,1]],'steel',.235);markers(m.marker,[-.6,0,.6].map(x=>[x,2.86,1.90] as const));roof={y:2.0,z:1.2,half:.8};break;}
  case 'tactical':{
   // A bonneted armoured crew truck: one tall body with leaning sides, small thick windows and a step all round.
   const back=-E+.06,arches=[{z:f0,y:R,r:R+.12},{z:r0,y:R,r:R+.12}];
   const lower=hull('sculpted-body',m.paint,[{z:back,half:1.19,low:.62,top:1.72,round:.03,edge:true},{z:1.98,half:1.21,low:.60,top:1.72,round:.03,edge:true},{z:2.02,half:1.13,low:.62,top:1.70,round:.10,roof:1.02,edge:true},{z:3.25,half:1.08,low:.64,top:1.56,round:.12,roof:.94},{z:E-.16,half:1.0,low:.68,top:1.42,round:.14,roof:.84}],arches,true);body=lower.mesh;
   const upper=hull('crew-body',m.paint,[{z:back,half:1.19,low:1.70,top:2.86,round:.06,roof:1.05,edge:true},{z:.92,half:1.21,low:1.70,top:2.90,round:.06,roof:1.07,edge:true}]);
   house({back:.90,header:1.52,front:2.02,belt:1.71,top:2.80,half:1.18,roof:1.06,door:1.02,eye:2.28,head:1.28,x:-.50},m.paint,{wall:false,roofTo:.88,roofHigh:.10});
   kit.onSkin(joinSurfaces([lower.data,upper.data]));
   for(const s of [-1,1])box('response-band',m.white,[.02,.10,1.94-back-.06],[s*1.208,1.55,(1.94+back+.06)/2]);livery([-1.1,1.30],.20);
   for(const [a,b] of [[-.10,.52],[-1.22,-.60],[-2.34,-1.72]] as const){both('port-frame',m.gloss,a-.05,b+.05,2.05,2.48,.010,1);both('side-windows',m.lens,a,b,2.10,2.43,.018,1);}
   seams([[[1.86,1.68],[1.86,.80]],[[1.02,1.68],[1.02,.80]]]);handle(1.21,1.58,1.16);
   kit.panel('rear-window',m.lens,'rear',[[-.62,2.08],[-.12,2.08],[-.12,2.45],[-.58,2.45]],.012,2,1);kit.panel('rear-window',m.lens,'rear',[[.12,2.08],[.62,2.08],[.58,2.45],[.12,2.45]],.012,2,1);kit.panel('rear-door-gap',m.dark,'rear',[[-.008,.75],[.008,.75],[.008,2.75],[-.008,2.75]],.012,1,1);
   for(const s of [-1,1]){box('entry-step',m.plastic,[.30,.07,2.10],[s*1.17,.60,.15],.02);box('mudguard-lip',m.plastic,[.06,.07,1.30],[s*1.17,1.17,f0],.02);if(!simple)kit.tube('grab-rail',[kit.local(s*1.08,2.96,-3.0),kit.local(s*1.08,3.02,-2.9),kit.local(s*1.08,3.02,.5),kit.local(s*1.08,2.96,.6)],.022,m.plastic,kit.root,5);}
   box('roof-hatch',m.gloss,[.86,.10,.86],[0,2.94,-1.35],.04);box('roof-unit',m.gloss,[.52,.16,.62],[.42,2.97,-2.6],.05);
   grille(.50,.86,1.30,E-.155,4,m.plastic);lamps({x:.76,y:1.04,z:E-.15,wide:.26,high:.20});
   // The heavy bumper with its push bars.
   hull('push-bumper',m.plastic,[{z:E-.28,half:1.20,low:.46,top:.82,round:.05,edge:true},{z:E-.02,half:1.12,low:.48,top:.80,round:.06}]);for(const s of [-1,1])box('push-bar',m.plastic,[.10,.78,.09],[s*.42,1.05,E-.05],.03);box('push-bar',m.plastic,[.94,.09,.09],[0,1.38,E-.05],.03);box('push-bar',m.plastic,[.94,.09,.09],[0,1.02,E-.05],.03);
   plate('front',[0,.64,E]);plate('rear',[-.70,.86,back-.005]);tails(back,.98,1.10,true);box('rear-bumper',m.plastic,[2.30,.20,.14],[0,.56,back+.02],.04);
   mirrors(1.20,2.10,1.92);for(const z of [f0,r0])wellAt(z,1.20);axleTube(f0);axleTube(r0);roll([[f0,0],[r0,1]],'truck',.34);markers(m.marker,[-.7,0,.7].map(x=>[x,2.93,1.50] as const));roof={y:2.90,z:1.2,half:1.05};break;}
  case 'armoured':{
   // A six-wheeled carrier: a low hull that slopes on every side, slits for windows and a flat lookout on top. No weapons.
   const middle=(f0+r0)/2,arches=[f0,middle,r0].map(z=>({z,y:R,r:R+.10}));
   const upper=hull('sculpted-body',m.paint,[{z:-E+.05,half:1.16,low:.98,top:1.86,round:.03,roof:.82,edge:true},{z:-E+.42,half:1.32,low:.92,top:2.06,round:.03,roof:.92,edge:true},{z:1.42,half:1.32,low:.92,top:2.08,round:.03,roof:.94,edge:true},{z:2.62,half:1.24,low:.94,top:1.54,round:.03,roof:.98,edge:true},{z:E-.03,half:1.02,low:1.02,top:1.26,round:.03,roof:.90}],arches,true);body=upper.mesh;kit.onSkin(upper.data);
   hull('belly',m.dark,[{z:-E+.30,half:.82,low:.58,top:1.10,round:.02,edge:true},{z:2.70,half:.82,low:.56,top:1.10,round:.02,edge:true},{z:E-.20,half:.76,low:.92,top:1.16,round:.02}]);
   // Slits: two for the driver on the front slope, three each side.
   const slope=Math.atan2(2.08-1.54,1.20);for(const s of [-1,1]){box('vision-frame',m.gloss,[.60,.05,.30],[s*.42,1.905,1.80],.02,[slope,0,0]);box('vision-block',m.lens,[.50,.05,.20],[s*.42,1.918,1.80],.02,[slope,0,0]);}
   for(const s of [-1,1])box('response-band',m.white,[.02,.075,3.10],[s*1.012,1.90,-.17],undefined,[0,0,s*.345]);livery([-.35,1.22],.16);
   for(const [a,b] of [[.55,1.05],[-.70,-.20],[-1.95,-1.45]] as const){both('port-frame',m.gloss,a-.05,b+.05,1.56,1.80,.012,1);both('side-windows',m.lens,a,b,1.60,1.76,.020,1);}
   kit.cylinder('lookout',1.24,.26,[0,2.20,-.35],m.paint,{sides:simple?10:20});kit.cylinder('lookout-hatch',.86,.07,[0,2.36,-.35],m.gloss,{sides:simple?10:20});for(let i=0;i<(simple?0:6);i++){const a=i/6*Math.PI*2;box('vision-block',m.lens,[.20,.09,.06],[Math.sin(a)*.60,2.27,-.35+Math.cos(a)*.60],.01,[0,a,0]);}
   for(const s of [-1,1]){box('stowage',m.gloss,[.22,.26,1.10],[s*1.02,1.98,-2.35],.04);box('side-step',m.plastic,[.16,.06,.40],[s*1.24,.78,(f0+middle)/2],.02);if(!simple)kit.tube('tow-loop',[kit.local(s*.62,1.02,E-.05),kit.local(s*.62,.92,E+.03),kit.local(s*.62,.82,E-.06)],.028,m.trim,kit.root,5);}
   lamps({x:.80,y:1.14,z:E-.02,wide:.24,high:.15});box('push-bumper',m.plastic,[2.16,.20,.18],[0,.90,E-.10],.05);plate('front',[0,.90,E]);tails(-E+.05,.92,1.16);kit.panel('rear-ramp',m.gloss,'rear',[[-.62,1.02],[.62,1.02],[.56,1.78],[-.56,1.78]],.012,1,1);plate('rear',[-.86,1.36,-E+.03]);
   for(const z of [f0,middle,r0]){wellAt(z,1.30);axleTube(z);}roll([[f0,0],[r0,1],[middle,1]],'truck',.38);roof={y:2.08,z:.6,half:.92};break;}
 }
 /** The invented force's name on both sides, as on its cars (police-dress.ts). */
 function livery(at:Place,size:number){if(!simple)for(const side of ['left','right'] as const)kit.word('police-name',m.white,side,'ACA POLICE',at,size,.012,.16);}
 /** An invented haulier's name along both sides of a load box. */
 function name(word:string,y:number,size:number,z:number){
  if(simple)return;const half=def.id.startsWith("aid-")?def.widthM/2-.032:1.294,wide=lettering(word,size,.17).width;
  for(const s of [-1,1]){const {quads}=lettering(word,size,.17),positions:number[]=[],uvs:number[]=[],indices:number[]=[],middle=z+(wide/2)+.1;
   for(const q of quads){const start=positions.length/3;for(const [x,up] of q){positions.push(s*half,y-size/2+up-kit.cog,middle+s*(x-wide/2));uvs.push(0,0);}const [a,b,c]=q as [Place,Place,Place],turn=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>0;indices.push(...(turn?[0,1,2,0,2,3]:[0,2,1,0,3,2]).map(i=>start+i));}
   kit.surface('haulier-name',{positions,uvs,indices},def.id.startsWith('aid-')?m.dark:m.paint);}
 }
 function wellAt(z:number,half:number){const r=R+.10,n=simple?6:10;for(const s of [-1,1]){kit.grid('wheel-well',m.dark,1,n,(u,v)=>{const a=u*Math.PI;return kit.local(s*(half-.01-(v)*.50),R+Math.sin(a)*(r+.004),z+Math.cos(a)*(r+.004));},u=>new Vector3(0,-Math.sin(u*Math.PI),-Math.cos(u*Math.PI)));kit.grid('wheel-well-wall',m.dark,1,n,(u,v)=>{const a=u*Math.PI;return v===0?kit.local(s*(half-.51),R+Math.sin(a)*r,z+Math.cos(a)*r):kit.local(s*(half-.51),R*.7,z);},()=>new Vector3(s,0,0));}}
 function freightDoors(z:number,low:number,high:number){
  box('freight-door-frame',m.trim,[2.50,.09,.03],[0,high-.065,z]);box('freight-door-frame',m.trim,[2.50,.09,.03],[0,low+.058,z]);if(simple)return;
  box('freight-door-gap',m.dark,[.016,high-low-.20,.012],[0,(low+high)/2,z-.004]);
  for(const x of [-.78,-.30,.30,.78]){kit.tube('freight-door-rod',[kit.local(x,low+.04,z-.035),kit.local(x,high-.04,z-.035)],.017,m.trim,kit.root,5);box('freight-door-lock',m.trim,[.20,.04,.03],[x+(x<0?.08:-.08),low+.95,z-.045]);}
  for(const s of [-1,1])for(const y of [.18,.42,.66,.90])box('freight-door-hinge',m.trim,[.14,.05,.02],[s*1.18,low+(high-low)*y,z-.012]);
  for(let i=0;i<6;i++)box('reflector-tape',i%2?m.white:m.tail,[.30,.05,.004],[-1.0+i*.4,low+.05,z-.018]);
 }
 const glass=panes.length?kit.surface('swept-glazing',joinSurfaces(panes),m.glass):null;
 return{body,glass,wheels,roof,eye:kit.local(-.5,2.2,E-1.2)};
}
