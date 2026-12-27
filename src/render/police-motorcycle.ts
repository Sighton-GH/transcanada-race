import {roadDebris} from './car-debris';
import {helmetShell} from './race-helmet';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Scene} from '@babylonjs/core/scene';
import type {VehicleDefinition,VehicleState} from '../vehicles/types';
import {batchRigMeshes} from './mesh-geometry';
import {headlampGlow,type CarVisual} from './car';
import {CarKit} from './car-kit';
import {annulusSurface,joinSurfaces,tyreSurface} from './car-surfaces';
import {dish,spoke} from './car-wheels';
import {emergencyGlow} from './emergency-glow';
import {lettering} from './line-letters';
import {hullSurface,type Section} from './road-hull';

/** Furthest the machine is drawn leaning, and how much of the way it gets there each frame. */
const LEAN_MAX=.78,LEAN_EASE=.12;
/**
 * Lean into a bend (radians, positive to the right): what balances the bend the front wheel is steering at this speed.
 * Drawn only; the body underneath stays upright on its four contact points (npc-definitions.ts).
 */
export function motorcycleLean(speedMps:number,steerRad:number,wheelbaseM:number):number{
 const lean=Math.atan(speedMps*speedMps*Math.tan(steerRad)/(wheelbaseM*9.80665));return Math.max(-LEAN_MAX,Math.min(LEAN_MAX,lean));
}

/** Leans the machine into its bend, and turns, steers and springs its two wheels, each from the pair of contact points it stands for. */
export function poseMotorcycle(def:VehicleDefinition,lean:TransformNode,wheels:CarVisual['wheels'],state:VehicleState):void{
 lean.rotation.z+=(-motorcycleLean(state.speedMps,state.steeringAngleRad,def.wheelbaseM)-lean.rotation.z)*LEAN_EASE;
 const travel=def.massKg*9.80665/4/def.springRateNPerM;
 for(const wheel of wheels){
  const [a,b]=wheel.front?[state.wheels.frontLeft,state.wheels.frontRight]:[state.wheels.rearLeft,state.wheels.rearRight];
  wheel.steer.position.y=def.wheelRadiusM+(a.compressionM+b.compressionM)/2-travel;wheel.steer.rotation.y=wheel.front?state.steeringAngleRad:0;wheel.spin.rotation.x=a.angleRad;
 }
}

/**
 * Original fictional Aca Police pursuit motorcycle with its rider: a flat twin with a half fairing, screen, panniers and
 * a lamp pole. No real maker's design, no real force's livery. Lamps, for anything that lights the road from them, in
 * metres from the ground under the middle of the machine (x right, y up, z forward, before the lean):
 * headlamp (0, .86, .92); flashing lamps (∓.2, .98, .72) front and (∓.07, 1.24, -1.0) on the pole; tail lamp (0, .82, -1.1).
 */
export function createMotorcycleVisual(scene:Scene,def:VehicleDefinition,level=5):CarVisual{
 const root=new TransformNode(def.id+'-rig',scene),lean=new TransformNode('motorcycle-lean',scene),simple=level<2;
 // It leans about the line where the tyres touch the road.
 lean.parent=root;lean.position.y=-def.cogHeightM;
 const kit=new CarKit(scene,lean,0,simple?0:1),{meshes}=kit,mat=kit.material.bind(kit),r=def.wheelRadiusM,front=def.wheelbaseM*(1-def.frontWeightFraction),rear=-def.wheelbaseM*def.frontWeightFraction,sides=simple?4:7;
 const paint=mat('road-paint',def.baseColor,.35,.27),dark=mat('rider-trim','#15191c',.15,.6),rubber=mat('rider-tyres','#101214',0,.9),metal=mat('rider-alloy','#80888c',.85,.36),glass=mat('rider-screen','#10181d',.1,.08),
  jacket=mat('rider-jacket','#1a242d',0,.82),bright=mat('rider-band','#c9dc58',0,.6),white=mat('rider-helmet','#eef1ec',.1,.22),leather=mat('rider-leather','#121518',0,.62),livery=mat('livery','#1f6f8c',.2,.35),
  lamps=mat('road-tail-lights','#c02218',.1,.26),headlamp=mat('headlight','#e9f1e6',.1,.2),blue=mat('waypoint-blue','#123f7c',.1,.24),red=mat('waypoint-red','#7c1510',.1,.24);
 lamps.emissiveColor.set(.65,.018,.008);headlamp.emissiveColor.set(...headlampGlow(.55));
 const hull=(name:string,m:PBRMaterial,sections:readonly Section[])=>kit.surface(name,hullSurface(sections,0,{corner:simple?1:3}),m);
 const box=(name:string,size:readonly [number,number,number],at:readonly [number,number,number],m:PBRMaterial,round=0,turn?:readonly [number,number,number])=>kit.box(name,size,at,m,{round,...(turn?{turn}:{})});
 const tube=(name:string,path:readonly (readonly [number,number,number])[],radius:number,m:PBRMaterial,parent=lean)=>kit.tube(name,path.map(p=>new Vector3(...p)),radius,m,parent,sides);
 // Bodywork: nose with its lamp, tank, seat, tail and the sides that cover the frame.
 hull('front-fairing',paint,[{z:.36,half:.20,low:.72,top:1.04,round:.07,under:.05,edge:true},{z:.56,half:.27,low:.66,top:1.07,round:.10,under:.08},{z:.74,half:.24,low:.70,top:1.02,round:.11,under:.09},{z:.86,half:.16,low:.76,top:.965,round:.08,under:.07},{z:.90,half:.12,low:.79,top:.93,round:.06,under:.05}]);
 hull('side-fairing',paint,[{z:-.02,half:.15,low:.52,top:.80,round:.05,under:.05,edge:true},{z:.16,half:.20,low:.40,top:.82,round:.05,under:.07},{z:.42,half:.21,low:.44,top:.80,round:.05,under:.09},{z:.58,half:.16,low:.58,top:.74,round:.05,under:.07}]);
 hull('tank',paint,[{z:-.17,half:.09,low:.80,top:.90,round:.04,under:.02,edge:true},{z:-.06,half:.145,low:.79,top:.97,round:.08,under:.03},{z:.14,half:.175,low:.80,top:1.03,round:.11,under:.04},{z:.34,half:.155,low:.82,top:1.02,round:.10,under:.04},{z:.42,half:.10,low:.86,top:.97,round:.05,under:.03}]);
 hull('seat',leather,[{z:-.86,half:.11,low:.79,top:.90,round:.04,edge:true},{z:-.70,half:.14,low:.76,top:.90,round:.05},{z:-.52,half:.145,low:.75,top:.855,round:.05},{z:-.14,half:.11,low:.76,top:.875,round:.05}]);
 hull('tail-fairing',paint,[{z:-1.08,half:.075,low:.79,top:.865,round:.03,under:.02,edge:true},{z:-.96,half:.12,low:.74,top:.885,round:.04,under:.03},{z:-.60,half:.14,low:.68,top:.80,round:.04,under:.04},{z:-.30,half:.12,low:.66,top:.79,round:.04,under:.04}]);
 // Screen: a bowed pane leaning back over the instruments.
 for(const inner of [0,1])kit.grid('wind-screen',glass,simple?1:4,simple?3:8,(u,v)=>{const a=(u-.5)*2,wide=.225-.055*v;return new Vector3(a*wide,1.0+.36*v-.05*a*a*v,.70-.20*v-.10*a*a-(inner?.006:0));},()=>new Vector3(0,.3,inner?-1:1));
 kit.oval('headlamp',[.17,.105,.05],[0,.86,.895],headlamp,{segments:simple?2:4});if(!simple)for(const s of [-1,1])kit.oval('side-lamp',[.06,.045,.04],[s*.115,.845,.875],headlamp,{segments:3});
 // Engine: a flat twin, its pipes and the bars that guard it.
 box('engine-case',[.26,.34,.42],[0,.44,.08],dark,.05);box('gearbox',[.20,.22,.30],[0,.44,-.24],metal,.04);
 for(const s of [-1,1]){
  kit.cylinder('cylinder-head',.17,.17,[s*.25,.46,.12],metal,{turn:[0,0,Math.PI/2],sides:simple?6:10});kit.cylinder('cylinder-cover',.19,.05,[s*.355,.46,.12],dark,{turn:[0,0,Math.PI/2],sides:simple?6:10,top:.13});
  if(!simple)for(let i=0;i<4;i++)kit.cylinder('cooling-fin',.205,.007,[s*(.18+i*.038),.46,.12],metal,{turn:[0,0,Math.PI/2],sides:10});
  tube('exhaust',[[s*.27,.40,.16],[s*.24,.28,.08],[s*.17,.24,-.25],[s*.21,.32,-.62]],.021,metal);tube('exhaust-can',[[s*.21,.32,-.60],[s*.235,.385,-1.02]],.05,metal);
  tube('swing-arm',[[s*.11,.40,-.28],[s*.10,r,rear]],.026,dark);if(!simple)tube('crash-bar',[[s*.14,.66,.36],[s*.42,.58,.30],[s*.43,.40,.28],[s*.14,.32,.26]],.013,metal);
  tube('sub-frame',[[s*.10,.70,-.28],[s*.12,.72,-.92]],.014,dark);
  box('foot-peg',[.11,.02,.05],[s*.20,.36,-.12],dark);
  // Hard case behind the rider's leg, with a lid line, a stripe and the name.
  box('pannier',[.20,.42,.56],[s*.345,.62,-.74],paint,.05);if(!simple){box('pannier-lid',[.206,.010,.566],[s*.345,.73,-.74],dark,.004);word('* ACA POLICE',s,.446,.655,-.74,.046);}box('pannier-stripe',[.006,.045,.46],[s*.4465,.575,-.74],livery);
  tube('hand-lever',[[s*.10,1.05,.46],[s*.22,1.09,.42],[s*.37,1.07,.33]],.013,dark);tube('mirror-stalk',[[s*.24,1.05,.50],[s*.37,1.20,.52]],.008,dark);box('mirror',[.13,.085,.03],[s*.385,1.215,.52],dark,.02);if(!simple)box('mirror-glass',[.11,.068,.006],[s*.385,1.215,.502],metal);
 }
 kit.oval('tail-lamp',[.15,.06,.045],[0,.825,-1.085],lamps,{segments:simple?2:3});box('registration-panel',[.20,.13,.008],[0,.66,-1.10],white,0,[-.15,0,0]);box('plate-holder',[.05,.20,.02],[0,.74,-1.075],dark,0,[-.15,0,0]);
 tube('lamp-pole',[[0,.82,-.98],[0,1.2,-1.0]],.013,dark);
 const lamp=(name:string,at:readonly [number,number,number],size:readonly [number,number,number],m:PBRMaterial)=>kit.box(name,size,at,m,{round:.02}),flashing=[lamp('waypoint-blue-front',[-.2,.98,.72],[.085,.045,.05],blue),lamp('waypoint-red-front',[.2,.98,.72],[.085,.045,.05],red),lamp('waypoint-blue-pole',[-.07,1.24,-1.0],[.125,.075,.10],blue),lamp('waypoint-red-pole',[.07,1.24,-1.0],[.125,.075,.10],red)];

 // Rider, seated and leaning a little forward.
 box('rider-torso',[.40,.52,.25],[0,1.14,-.22],jacket,.11,[.24,0,0]);kit.cylinder('rider-reflective-band',1,.05,[0,1.10,-.23],bright,{turn:[.24,0,0],sides:simple?8:14}).scaling.set(.412,1,.262);box('rider-hips',[.35,.22,.32],[0,.95,-.35],leather,.09);
 tube('rider-neck',[[0,1.34,-.17],[0,1.44,-.13]],.055,jacket);
 helmetShell(kit,0,1.52,-.09,white,glass,leather,livery);
 if(!simple)for(const s of [-1,1])kit.oval('rider-shoulder-guard',[.15,.13,.18],[s*.18,1.33,-.17],leather,{segments:3});
 if(!simple){word('ACA',0,.139,1.17,-.34,.075);}
 for(const s of [-1,1]){
  tube('rider-arm',[[s*.18,1.32,-.18],[s*.335,1.13,.06],[s*.34,1.08,.30]],.055,jacket);box('rider-glove',[.085,.075,.12],[s*.34,1.075,.345],leather,.03);
  tube('rider-leg',[[s*.12,.93,-.32],[s*.225,.80,.12]],.088,leather);tube('rider-leg',[[s*.225,.80,.12],[s*.20,.44,-.10]],.066,leather);kit.oval('rider-knee',[.16,.16,.16],[s*.225,.80,.12],leather,{segments:2});
  box('rider-boot',[.09,.11,.27],[s*.205,.40,-.06],dark,.035);
 }
 /** The invented force's name: on the cases beside the rear wheel, or (side 0) across the rider's back. */
 function word(text:string,side:number,out:number,y:number,z:number,height:number):void{
  const {quads,width}=lettering(text,height,.17),positions:number[]=[],uvs:number[]=[],indices:number[]=[];
  for(const quad of quads){const start=positions.length/3;for(const [u,v] of quad){const a=u-width/2,b=v-height/2;positions.push(...(side?[side*out,y+b,z+side*a]:[a,y+b*.97,z-.02+b*.24]));uvs.push(0,0);}
   const [a,b,c]=quad as unknown as [[number,number],[number,number],[number,number]],turn=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>0;indices.push(...(turn?[0,1,2,0,2,3]:[0,2,1,0,3,2]).map(i=>start+i));}
  kit.surface('police-name',{positions,uvs,indices},side?dark:bright);
 }

 const wheels:CarVisual['wheels']=[];
 for(const isFront of [true,false]){
  const steer=new TransformNode('motorcycle-steer',scene);steer.parent=lean;steer.position.set(0,r,isFront?front:rear);
  const spin=new TransformNode('motorcycle-spin',scene);spin.parent=steer;
  const width=isFront?.115:.165,segments=simple?12:22,lip=width*.40;
  kit.surface('motorcycle-tyre',tyreSurface(r,width/1.035,segments,simple?0:1),rubber,spin);
  const rim=[-1,1].flatMap(s=>[dish([[r*.75,lip],[r*.765,lip+.004],[r*.70,lip-.004],[r*.66,.012]],s,segments),...(simple?[dish([[r*.66,.012],[.001,.03]],s,segments)]:Array.from({length:5},(_,k)=>spoke(r,{angle:k*Math.PI*.4,sweep:.18,from:.16,to:.70,inner:.13,outer:.09},.030,.0,s,1))),dish([[r*.20,.034],[.001,.040]],s,simple?6:10)]);
  kit.surface('motorcycle-rim',joinSurfaces(rim),metal,spin);
  if(!simple){const disc=(s:number)=>{const data=annulusSurface(r*.30,r*.50,.006,16);for(let i=0;i<data.positions.length;i+=3)data.positions[i]!+=s*.055;return data;};kit.surface('brake-disc',joinSurfaces(isFront?[disc(-1),disc(1)]:[disc(1)]),metal,spin);}
  // Mudguard close over the tyre: the front one turns with the wheel.
  const from=isFront?.12:.30,to=isFront?.80:.86;for(const under of [0,1])kit.grid('mudguard',under?dark:paint,2,simple?5:10,(u,v)=>{const a=(from+(to-from)*u)*Math.PI,x=(v-.5)*2,k=r+.035-(under?.007:0)-.018*x*x;return new Vector3(x*(width/2+.012),Math.sin(a)*k,Math.cos(a)*k);},u=>{const a=(from+(to-from)*u)*Math.PI;return new Vector3(0,Math.sin(a)*(under?-1:1),Math.cos(a)*(under?-1:1));},steer);
  if(isFront)for(const s of [-1,1]){tube('front-fork',[[s*.095,0,0],[s*.095,.40,-.17]],.024,dark,steer);tube('fork-tube',[[s*.095,.38,-.162],[s*.095,.70,-.30]],.018,metal,steer);if(!simple)kit.box('brake-caliper',[.035,.09,.05],[s*.075,.05,-.115],dark,{parent:steer});}
  wheels.push({steer,spin,front:isFront});
 }
 batchRigMeshes(meshes,new Set<Mesh>(flashing));
 const debris=roadDebris(root,kit,def,wheels,paint);
 return {root,wheels,paint,lamps,meshes,carriers:[lean],cockpitEye:new Vector3(0,1.5-def.cogHeightM,.05),
  update(state,brake=false){
   paint.albedoColor=Color3.FromHexString(state.cosmetics.paint);lamps.emissiveColor.set(brake?2:.65,.018,.008);poseMotorcycle(def,lean,wheels,state);debris?.(state);
  },
  setLights(lights){headlamp.emissiveColor.set(...headlampGlow(.55+.45*lights.beam));},
  setEmergency(active,time,reducedMotion){const glow=emergencyGlow(active,time,reducedMotion);blue.emissiveColor.set(...glow.blue);red.emissiveColor.set(...glow.red);},
  dispose(){root.dispose(false);for(const material of kit.materials)material.dispose();},
 };
}
