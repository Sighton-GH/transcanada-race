import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Scene} from '@babylonjs/core/scene';
import type {VehicleDefinition,VehicleState} from '../vehicles/types';
import {batchRigMeshes} from './mesh-geometry';
import type {CarVisual} from './car';
import {emergencyGlow} from './emergency-glow';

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
 * Original fictional Waypoint pursuit motorcycle with its rider: a flat twin with a half fairing, screen, panniers and
 * a lamp pole. No real maker's design, no real force's livery. Lamps, for anything that lights the road from them, in
 * metres from the ground under the middle of the machine (x right, y up, z forward, before the lean):
 * headlamp (0, .86, .92); flashing lamps (∓.2, .98, .72) front and (∓.07, 1.24, -1.0) on the pole; tail lamp (0, .82, -1.1).
 */
export function createMotorcycleVisual(scene:Scene,def:VehicleDefinition):CarVisual{
 const root=new TransformNode(def.id+'-rig',scene),lean=new TransformNode('motorcycle-lean',scene);
 // It leans about the line where the tyres touch the road.
 lean.parent=root;lean.position.y=-def.cogHeightM;
 const meshes:Mesh[]=[],materials:PBRMaterial[]=[];
 const mat=(name:string,color:string,metallic=0,roughness=.5)=>{const m=new PBRMaterial(name+'-'+root.uniqueId,scene);m.albedoColor=Color3.FromHexString(color);m.metallic=metallic;m.roughness=roughness;materials.push(m);return m;};
 const paint=mat('road-paint',def.baseColor,.45,.27),dark=mat('rider-trim','#1b2529',.15,.6),rubber=mat('rider-tyres','#121517',0,.9),metal=mat('rider-alloy','#8f999d',.88,.3),glass=mat('rider-screen','#2b4c58',.1,.1),
  jacket=mat('rider-jacket','#22323a',0,.82),bright=mat('rider-band','#c9dc58',0,.6),white=mat('rider-helmet','#eef1ec',.1,.22),leather=mat('rider-leather','#14191b',0,.62),
  lamps=mat('road-tail-lights','#c02218',.1,.26),headlamp=mat('rider-headlamp','#e9f1e6',.1,.2),blue=mat('waypoint-blue','#2c83be',.1,.24),red=mat('waypoint-red','#cb4329',.1,.24);
 lamps.emissiveColor.set(.65,.018,.008);headlamp.emissiveColor.set(1.3,1.3,1.15);
 const add=(mesh:Mesh,material:PBRMaterial,parent:TransformNode=lean)=>{mesh.parent=parent;mesh.material=material;mesh.receiveShadows=true;meshes.push(mesh);return mesh;};
 const box=(name:string,w:number,h:number,d:number,x:number,y:number,z:number,material:PBRMaterial,parent?:TransformNode)=>{const m=add(MeshBuilder.CreateBox(name,{width:w,height:h,depth:d},scene),material,parent);m.position.set(x,y,z);return m;};
 const round=(name:string,x:number,y:number,z:number,sx:number,sy:number,sz:number,material:PBRMaterial,parent?:TransformNode,segments=7)=>{const m=add(MeshBuilder.CreateSphere(name,{diameter:1,segments},scene),material,parent);m.position.set(x,y,z);m.scaling.set(sx,sy,sz);return m;};
 const tube=(name:string,path:[number,number,number][],radius:number|number[],material:PBRMaterial,parent?:TransformNode,tessellation=8)=>add(MeshBuilder.CreateTube(name,{path:path.map(p=>new Vector3(...p)),tessellation,cap:Mesh.CAP_ALL,...(typeof radius==='number'?{radius}:{radiusFunction:(i:number)=>radius[i]!})},scene),material,parent);
 const r=def.wheelRadiusM,front=def.wheelbaseM*(1-def.frontWeightFraction),rear=-def.wheelbaseM*def.frontWeightFraction;

 // Machine.
 tube('frame-spine',[[0,.93,.44],[0,.78,.2],[0,.7,-.2],[0,.74,-.62]],.035,dark);
 for(const side of [-1,1]){
  tube('frame-cradle',[[side*.05,.9,.42],[side*.13,.42,.26],[side*.13,.32,-.12],[side*.11,.62,-.42]],.02,dark);
  tube('swing-arm',[[side*.12,.38,-.3],[side*.11,r,rear]],.028,metal);
  tube('cylinder-head',[[side*.16,.46,.1],[side*.39,.48,.1]],[.105,.085],metal,undefined,10);
  tube('exhaust',[[side*.34,.42,.14],[side*.28,.28,.05],[side*.2,.24,-.3],[side*.2,.36,-.95]],[.026,.03,.04,.055],metal);
  const pannier=round('pannier',side*.35,.62,-.72,.24,.48,.62,paint);pannier.rotation.x=.05;
  box('pannier-band',.012,.07,.4,side*.465,.64,-.72,dark);
  tube('hand-lever',[[side*.17,1.06,.4],[side*.36,1.05,.35]],.012,metal);
  tube('mirror-stalk',[[side*.24,1.05,.46],[side*.36,1.2,.5]],.009,dark);round('mirror',side*.37,1.21,.5,.13,.085,.04,dark,undefined,3);
  box('foot-peg',.12,.02,.05,side*.2,.36,-.12,dark);
 }
 round('engine-case',0,.44,.06,.36,.4,.56,metal);box('gearbox',.24,.26,.3,0,.42,-.24,dark);
 round('tank',0,.88,.12,.38,.32,.66,paint);round('seat',0,.83,-.4,.33,.13,.82,leather);round('tail-fairing',0,.79,-.78,.3,.2,.62,paint);
 round('front-fairing',0,.9,.6,.54,.46,.56,paint);round('belly-pan',0,.27,.12,.34,.18,.7,paint);
 const screen=round('wind-screen',0,1.16,.55,.44,.42,.07,glass);screen.rotation.x=-.5;
 const lamp=round('headlamp',0,.86,.855,.24,.15,.09,headlamp);lamp.rotation.x=-.1;
 round('tail-lamp',0,.82,-1.08,.17,.07,.05,lamps,undefined,3);
 box('registration-panel',.2,.13,.01,0,.66,-1.1,white).rotation.x=-.15;
 tube('lamp-pole',[[.0,.82,-.98],[0,1.2,-1.0]],.013,dark);
 const flashing=[round('waypoint-blue-front',-.2,.98,.72,.09,.07,.07,blue,undefined,3),round('waypoint-red-front',.2,.98,.72,.09,.07,.07,red,undefined,3),
  round('waypoint-blue-pole',-.07,1.24,-1.0,.13,.1,.1,blue,undefined,3),round('waypoint-red-pole',.07,1.24,-1.0,.13,.1,.1,red,undefined,3)];

 // Rider, seated and leaning a little forward.
 const torso=round('rider-torso',0,1.12,-.22,.42,.6,.3,jacket);torso.rotation.x=.24;
 const band=round('rider-reflective-band',0,1.1,-.225,.43,.09,.31,bright);band.rotation.x=.24;
 round('rider-hips',0,.92,-.34,.36,.24,.34,leather);
 tube('rider-neck',[[0,1.34,-.15],[0,1.44,-.12]],.055,jacket);
 round('rider-helmet',0,1.52,-.08,.25,.28,.3,white,undefined,10);const visor=round('rider-visor',0,1.525,-.02,.225,.12,.22,dark,undefined,8);visor.rotation.x=.08;
 for(const side of [-1,1]){
  tube('rider-arm',[[side*.18,1.32,-.16],[side*.33,1.14,.08],[side*.31,1.07,.34]],[.068,.056,.042],jacket);
  round('rider-glove',side*.31,1.065,.36,.085,.08,.12,leather,undefined,3);
  tube('rider-leg',[[side*.11,.92,-.32],[side*.23,.79,.1],[side*.21,.46,-.1]],[.092,.076,.056],leather);
  round('rider-boot',side*.21,.4,-.07,.1,.12,.28,dark,undefined,3);
 }

 const wheels:CarVisual['wheels']=[];
 for(const isFront of [true,false]){
  const steer=new TransformNode('motorcycle-steer',scene);steer.parent=lean;steer.position.set(0,r,isFront?front:rear);
  const spin=new TransformNode('motorcycle-spin',scene);spin.parent=steer;
  const width=isFront?.13:.17,tyre=add(MeshBuilder.CreateTorus('motorcycle-tyre',{diameter:(r-width/2)*2,thickness:width,tessellation:20},scene),rubber,spin);tyre.rotation.z=Math.PI/2;
  const rim=add(MeshBuilder.CreateTorus('motorcycle-rim',{diameter:(r-width)*2,thickness:.035,tessellation:20},scene),metal,spin);rim.rotation.z=Math.PI/2;
  for(const side of [-1,1]){const disc=add(MeshBuilder.CreateCylinder('brake-disc',{diameter:r*.95,height:.006,tessellation:18},scene),metal,spin);disc.rotation.z=Math.PI/2;disc.position.x=side*.055;}
  const hub=add(MeshBuilder.CreateCylinder('motorcycle-hub',{diameter:.09,height:.14,tessellation:10},scene),dark,spin);hub.rotation.z=Math.PI/2;
  for(let k=0;k<5;k++){const a=k*Math.PI*.4,spoke=box('wheel-spoke',.03,(r-width)*.98,.03,0,Math.cos(a)*(r-width)*.5,Math.sin(a)*(r-width)*.5,dark,spin);spoke.rotation.x=a;}
  if(isFront){for(const side of [-1,1])tube('front-fork',[[side*.1,0,0],[side*.1,.62,-.3]],.027,metal,steer);
   const guard=box('front-mudguard',.15,.02,.34,0,r+.03,-.02,paint,steer);guard.rotation.x=-.05;}
  wheels.push({steer,spin,front:isFront});
 }
 batchRigMeshes(meshes,new Set(flashing));
 return {root,wheels,paint,lamps,meshes,carriers:[lean],cockpitEye:new Vector3(0,1.5-def.cogHeightM,.05),
  update(state,brake=false){
   paint.albedoColor=Color3.FromHexString(state.cosmetics.paint);lamps.emissiveColor.set(brake?2:.65,.018,.008);poseMotorcycle(def,lean,wheels,state);
  },
  setEmergency(active,time,reducedMotion){const glow=emergencyGlow(active,time,reducedMotion);blue.emissiveColor.set(...glow.blue);red.emissiveColor.set(...glow.red);},
  dispose(){root.dispose(false);for(const material of materials)material.dispose();},
 };
}
