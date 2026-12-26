import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3,Quaternion} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {Material} from '@babylonjs/core/Materials/material';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {FresnelParameters} from '@babylonjs/core/Materials/fresnelParameters';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Light} from '@babylonjs/core/Lights/light';
import {SpotLight} from '@babylonjs/core/Lights/spotLight';
import {Constants} from '@babylonjs/core/Engines/constants';
import type {Scene} from '@babylonjs/core/scene';
import type {ReplayAircraft} from '../race/replay';
import type {Vec3} from '../vehicles';
import {CarKit} from './car-kit';
import {CarSkin,gatherAircraft,type AircraftShape} from './actor-visual';
import {hullSurface,type Section} from './road-hull';

/** Turns a second from which the blades are seen as a disc and no longer one by one. */
const BLUR_FROM=2.2;
/** What moves by itself on the aircraft, and where it hangs. */
interface AircraftNodes{rotor:TransformNode;tailRotor:TransformNode;lamp:TransformNode;}
function aircraftNodes(scene:Scene,root:TransformNode):AircraftNodes{
 const node=(name:string,x:number,y:number,z:number)=>{const made=new TransformNode(name,scene);made.parent=root;made.position.set(x,y,z);return made;};
 return{rotor:node('main-rotor-spin',0,1.95,0),tailRotor:node('tail-rotor-spin',0,.62,-6.86),lamp:node('search-light',-.34,-1.02,1.35)};
}
/**
 * Original fictional Aca Police observation aircraft: a light helicopter with a glazed nose, engine deck, tail boom, shrouded
 * tail rotor, skids and a search light under its nose. No maker's design and no real force's livery. Built part by part here;
 * the game draws them as one mesh.
 */
export function buildHelicopter(scene:Scene):AircraftNodes&{root:TransformNode;meshes:Mesh[];materials:PBRMaterial[]}{
  const root=new TransformNode('waypoint-observation-aircraft',scene),kit=new CarKit(scene,root,0,2),materials:PBRMaterial[]=[],{rotor,tailRotor,lamp}=aircraftNodes(scene,root);
  const mat=(name:string,color:string,metallic=.2,roughness=.4)=>{const m=new PBRMaterial(name,scene);m.albedoColor=Color3.FromHexString(color);m.metallic=metallic;m.roughness=roughness;materials.push(m);return m;};
  const paint=mat('waypoint-airframe','#dfe4e1',.15,.26),livery=mat('airframe-livery','#1f6f8c',.3,.3),trim=mat('airframe-trim','#12181c',.2,.5),glass=mat('airframe-glazing','#070c10',.1,.06),metal=mat('airframe-metal','#6d777b',.8,.36),rubber=mat('rotor-composite','#191d20',.1,.6),
   red=mat('airframe-red-lamp','#a01410',.1,.2),green=mat('airframe-green-lamp','#12803a',.1,.2);red.emissiveColor.set(1.4,.05,.03);green.emissiveColor.set(.05,1.2,.25);
  const strobe=mat('airframe-strobe','#8c1510',.1,.2),lens=mat('search-light-lens','#dfe6e8',.3,.1);
  const hull=(name:string,m:PBRMaterial,sections:readonly Section[],corner=6)=>kit.surface(name,hullSurface(sections,0,{corner}),m);
  // Cabin: an egg that narrows behind the doors and runs into the boom.
  const body:readonly Section[]=[{z:-3.25,half:.24,low:.10,top:.60,round:.22,under:.20,edge:true},{z:-2.55,half:.34,low:-.08,top:.68,round:.30,under:.28},{z:-1.80,half:.62,low:-.50,top:.80,round:.42,under:.42},{z:-1.0,half:.86,low:-.84,top:.90,round:.48,under:.44},{z:-.1,half:.95,low:-.94,top:.94,round:.50,under:.42},{z:.9,half:.94,low:-.94,top:.90,round:.52,under:.44},{z:1.55,half:.86,low:-.90,top:.72,round:.56,under:.48},{z:2.05,half:.70,low:-.82,top:.40,round:.52,under:.46},{z:2.42,half:.46,low:-.70,top:.02,round:.34,under:.32},{z:2.60,half:.22,low:-.56,top:-.22,round:.16,under:.15}];
  const cabin=hull('formed-cabin',paint,body);kit.onSkin({positions:[...cabin.getVerticesData(VertexBuffer.PositionKind)!],indices:[...cabin.getIndices()!],uvs:[]});
  // Glass: a wrap-round nose in two panes, chin windows, and doors with big windows; all on the skin, with seams between.
  for(const s of [-1,1]){
   const side=s<0?'left' as const:'right' as const;
   kit.patch('cockpit-glazing',glass,'top',10,12,(u,v)=>[s*(.035+(.70-.25*v**2)*u),1.02+1.36*v],.012);kit.patch('cockpit-glazing',glass,'front',8,8,(u,v)=>[s*(.035+(.60-.06*v)*u),-.28+.62*v],.014);
   kit.patch('chin-window',glass,'front',6,4,(u,v)=>[s*(.10+.34*u),-.62+.20*v+.03*u],.014);
   kit.panel('front-door-window',glass,side,[[.52,-.12],[1.62,-.12],[1.30,.60],[.52,.66]],.012,8,5);kit.panel('rear-door-window',glass,side,[[-.78,-.10],[.32,-.12],[.32,.66],[-.66,.62]],.012,8,5);
   kit.seam('door-seam',trim,side,[[1.72,-.16],[1.66,-.62],[.46,-.66],[.46,.70],[1.30,.66]],.012,.006,4);kit.seam('door-seam',trim,side,[[.40,.70],[.40,-.66],[-.84,-.62],[-.86,-.10],[-.72,.66]],.012,.006,4);
   for(const z of [.56,-.72])kit.panel('door-handle',metal,side,[[z,-.27],[z+.18,-.27],[z+.18,-.235],[z,-.235]],.02,2,1);
   // Stripe that rises along the cabin into the boom, and the invented force's name.
   kit.patch('airframe-livery',livery,side,22,3,(u,v)=>[-2.6+4.6*u,-.40+.10*(1-u)**2*2.6+.15*(v-.5)*(1.15-.5*u)],.024);
   word('ACA POLICE',s,-.15,-.52,.125,trim);word('*',s,1.02,-.54,.14,livery);
  }
  // Engine deck with intakes and exhaust, and the fairing round the mast.
  hull('engine-fairing',paint,[{z:-2.35,half:.20,low:.55,top:.86,round:.14,edge:true},{z:-1.65,half:.42,low:.60,top:1.20,round:.26},{z:-.70,half:.52,low:.70,top:1.38,round:.30},{z:.15,half:.44,low:.70,top:1.30,round:.28},{z:.62,half:.24,low:.72,top:1.02,round:.18}]);
  for(const s of [-1,1]){kit.box('engine-intake',[.05,.26,.44],[s*.475,1.02,-.32],trim,{round:.02});for(let i=0;i<4;i++)kit.box('engine-louvre',[.02,.018,.40],[s*.505,.94+i*.055,-.32],metal);kit.tube('engine-exhaust',[new Vector3(s*.22,1.12,-1.55),new Vector3(s*.30,1.20,-1.95),new Vector3(s*.36,1.22,-2.18)],.095,metal);}
  hull('mast-fairing',livery,[{z:-.55,half:.14,low:1.25,top:1.62,round:.08,edge:true},{z:-.15,half:.20,low:1.25,top:1.72,round:.12},{z:.25,half:.10,low:1.22,top:1.55,round:.07}],4);
  // Boom, fin round the tail rotor, and the level tail.
  hull('tapered-tail-boom',paint,[{z:-6.35,half:.11,low:.34,top:.60,round:.10,under:.10,edge:true},{z:-3.20,half:.235,low:.12,top:.60,round:.22,under:.20}]);
  const ring=(name:string,m:PBRMaterial,radius:number,thick:number,x:number)=>{const mesh=kit.add(MeshBuilder.CreateTorus(name,{diameter:radius*2,thickness:thick,tessellation:28},scene),m);mesh.rotation.z=Math.PI/2;mesh.position.set(x,.62,-6.86);return mesh;};
  ring('tail-shroud',livery,.60,.20,0).scaling.set(1,1.25,1);
  hull('vertical-tail',livery,[{z:-7.55,half:.03,low:1.16,top:2.02,round:.02,edge:true},{z:-7.20,half:.055,low:1.10,top:2.0,round:.03},{z:-6.70,half:.05,low:1.08,top:1.42,round:.03},{z:-6.40,half:.02,low:1.05,top:1.12,round:.01}],2);
  kit.box('tail-stabilizer',[2.10,.05,.46],[0,.42,-5.55],paint,{round:.02});for(const s of [-1,1]){hull('stabilizer-end',livery,[{z:-5.90,half:.02,low:.05,top:.80,round:.01,edge:true},{z:-5.30,half:.02,low:.20,top:.72,round:.01}],2).position.x=s*1.05;kit.oval('position-lamp',[.05,.05,.09],[s*1.08,.44,-5.32],s<0?red:green,{segments:3});}
  kit.oval('tail-lamp',[.06,.06,.06],[0,1.98,-7.56],strobe,{segments:3});kit.oval('belly-strobe',[.12,.07,.12],[0,-.955,-.35],strobe,{segments:4});
  // Skids on two bowed legs, with steps.
  for(const s of [-1,1]){
   kit.tube('landing-skid',[[1.12,-1.18,2.15],[1.12,-1.33,1.92],[1.12,-1.36,1.6],[1.12,-1.36,-1.75]].map(([x,y,z])=>new Vector3(s*x!,y!,z!)),.045,metal);kit.box('skid-step',[.12,.025,1.5],[s*1.13,-1.30,.55],trim);
   for(const z of [-.95,1.15])kit.tube('skid-strut',[[.42,-.80,z],[.80,-.98,z],[1.04,-1.20,z],[1.12,-1.36,z]].map(([x,y,k])=>new Vector3(s*x!,y!,k!)),.036,trim);
  }
  kit.tube('radio-aerial',[new Vector3(0,-.92,-1.0),new Vector3(0,-1.18,-1.22)],.012,trim);kit.tube('nose-probe',[new Vector3(.12,-.40,2.55),new Vector3(.12,-.40,2.92)],.010,metal);
  // Mast, hub and four drooping blades.
  kit.cylinder('main-rotor-mast',.10,.42,[0,1.76,0],metal,{sides:12});
  kit.cylinder('main-rotor-hub',.42,.09,[0,0,0],trim,{parent:rotor,sides:16});kit.cylinder('main-rotor-cap',.20,.10,[0,.08,0],metal,{parent:rotor,sides:12,top:.10});
  for(let i=0;i<4;i++){const bladeRoot=new TransformNode('rotor-blade-pitch',scene);bladeRoot.parent=rotor;bladeRoot.rotation.y=i*Math.PI/2;kit.box('blade-grip',[.10,.06,.52],[0,0,.38],metal,{parent:bladeRoot,round:.02});
   const from=kit.meshes.length-1;kit.grid('composite-rotor-blade',rubber,1,5,(u,v)=>new Vector3((v-.32)*(.25-.07*Math.max(0,u-.86)/.14)*-1,.012-.10*u*u+(v>.5?-.014:0),.55+4.15*u),()=>Vector3.Up(),bladeRoot);kit.grid('composite-rotor-blade',rubber,1,5,(u,v)=>new Vector3((v-.32)*(.25-.07*Math.max(0,u-.86)/.14)*-1,-.012-.10*u*u+(v>.5?.010:0),.55+4.15*u),()=>Vector3.Down(),bladeRoot);kit.box('blade-tip',[.20,.018,.24],[-.045,-.088,4.58],paint,{parent:bladeRoot});
   // All four turn as one part.
   const back=rotor.computeWorldMatrix(true).clone().invert();bladeRoot.computeWorldMatrix(true);for(const mesh of kit.meshes.slice(from)){const place=mesh.computeWorldMatrix(true).multiply(back);mesh.position.setAll(0);mesh.rotation.setAll(0);mesh.scaling.setAll(1);mesh.bakeTransformIntoVertices(place);mesh.parent=rotor;}bladeRoot.dispose();}
  kit.cylinder('tail-rotor-hub',.18,.20,[0,0,0],metal,{parent:tailRotor,sides:12,turn:[0,0,Math.PI/2]});for(let i=0;i<7;i++){const a=i*Math.PI*2/7;kit.box('tail-rotor-blade',[.025,.46,.085],[0,Math.cos(a)*.31,Math.sin(a)*.31],rubber,{parent:tailRotor,turn:[a,.25,0]});}
  for(let i=0;i<3;i++){const a=.5+i*Math.PI*2/3;kit.tube('tail-rotor-stator',[new Vector3(.07,.62,-6.86),new Vector3(.07,.62+Math.cos(a)*.62,-6.86+Math.sin(a)*.55)],.018,trim);}
  // Search light and camera in two balls under the nose; the light turns to what it follows.
  kit.cylinder('search-light-body',.34,.36,[0,0,-.02],trim,{parent:lamp,turn:[Math.PI/2,0,0],sides:18,top:.26});kit.cylinder('search-light-lens',.29,.02,[0,0,.17],lens,{parent:lamp,turn:[Math.PI/2,0,0],sides:18});kit.tube('search-light-arm',[new Vector3(-.34,-.78,1.25),new Vector3(-.34,-.90,1.32)],.05,trim);
  kit.oval('observation-gimbal',[.36,.38,.36],[.34,-1.02,1.30],trim,{segments:8});kit.cylinder('gimbal-window',.17,.02,[.34,-1.04,1.485],glass,{turn:[Math.PI/2,0,0],sides:14});kit.box('gimbal-mount',[.22,.14,.24],[.34,-.86,1.28],trim,{round:.04});
  return{root,meshes:kit.meshes,materials,rotor,tailRotor,lamp};
  function word(text:string,side:number,z:number,y:number,height:number,m:PBRMaterial){kit.word('airframe-name',m,side<0?'left':'right',text,[z,y],height,.030,.17);}
}
/** Built once: the next aircraft is then no work on the frame it arrives. */
let shape:AircraftShape|null=null;
function aircraftShape(scene:Scene):AircraftShape{
 if(shape)return shape;
 const built=buildHelicopter(scene);shape=gatherAircraft('waypoint-observation-aircraft',built.root,built.meshes,[built.rotor,built.tailRotor,built.lamp]);
 built.root.dispose(false);for(const material of built.materials)material.dispose();return shape;
}

/** The aircraft in the game. Rotor and flight transforms are supplied by recorded/authoritative aircraft state, never by a visual timer. */
export class HelicopterVisual {
 readonly root:TransformNode;readonly meshes:Mesh[];
 private readonly rotor:TransformNode;private readonly tailRotor:TransformNode;private readonly lamp:TransformNode;private readonly skin:CarSkin;
 private readonly materials:StandardMaterial[]=[];
 private readonly beam:Mesh;private readonly beamMaterial:StandardMaterial;private readonly light:SpotLight;private readonly ownsLight:boolean;
 private readonly disc:Mesh;private readonly strobe:number;private readonly lens:number;
 constructor(scene:Scene,sharedLight?:SpotLight){
  const parts=aircraftShape(scene),root=this.root=new TransformNode('waypoint-observation-aircraft',scene),{rotor,tailRotor,lamp}=aircraftNodes(scene,root);
  this.rotor=rotor;this.tailRotor=tailRotor;this.lamp=lamp;const skin=this.skin=new CarSkin(scene,parts,root,[rotor,tailRotor,lamp],'waypoint-observation-skin');this.meshes=[skin.mesh];this.strobe=skin.column('airframe-strobe');this.lens=skin.column('search-light-lens');
  // Blades too quick to follow show as a faint disc.
  const disc=new StandardMaterial('rotor-blur',scene);disc.disableLighting=true;disc.emissiveColor=new Color3(.16,.17,.18);disc.alpha=.16;disc.backFaceCulling=false;disc.disableDepthWrite=true;this.materials.push(disc);
  const blur=(radius:number,tail:boolean)=>{const mesh=MeshBuilder.CreateDisc('rotor-blur',{radius,tessellation:48},scene);if(tail){mesh.rotation.y=Math.PI/2;mesh.position.copyFrom(tailRotor.position);}else{mesh.rotation.x=Math.PI/2;mesh.position.set(0,rotor.position.y-.05,0);}return mesh;};
  this.disc=Mesh.MergeMeshes([blur(4.7,false),blur(.56,true)],true)!;this.disc.name='rotor-blur';this.disc.material=disc;this.disc.parent=root;this.disc.isPickable=false;this.disc.setEnabled(false);
  const glow=this.beamMaterial=new StandardMaterial('aircraft-searchlight-haze',scene);glow.disableLighting=true;glow.emissiveColor=new Color3(.80,.85,.92);glow.alpha=.28;glow.backFaceCulling=false;glow.disableDepthWrite=true;glow.alphaMode=Constants.ALPHA_ADD;glow.transparencyMode=Material.MATERIAL_ALPHABLEND;this.materials.push(glow);
  this.beam=MeshBuilder.CreateCylinder('searchlight-volume',{height:1,diameterTop:12,diameterBottom:.4,tessellation:28,subdivisions:8,cap:Mesh.NO_CAP},scene);this.beam.material=glow;this.beam.isPickable=false;this.beam.setEnabled(false);
  // Its edge is soft, because the skin of the cone shows less the more it is seen from the side; brightest at the lamp, and faint
  // where it reaches the car, round which the camera is.
  const soft=glow.emissiveFresnelParameters=new FresnelParameters();soft.leftColor=Color3.Black();soft.rightColor=Color3.White();soft.power=1.4;soft.bias=0;
  const cone=this.beam.getVerticesData(VertexBuffer.PositionKind)!,colors:number[]=[];for(let i=0;i<cone.length;i+=3){const far=cone[i+1]!+.5;colors.push(1,1,1,Math.max(0,1-far)**1.7*.66+.34*Math.min(1,(1-far)*4));}
  this.beam.setVerticesData(VertexBuffer.ColorKind,colors);this.beam.hasVertexAlpha=true;
  this.ownsLight=!sharedLight;this.light=sharedLight??new SpotLight('waypoint-searchlight',Vector3.Zero(),new Vector3(0,-1,0),Math.PI/7,4,scene);this.light.diffuse=new Color3(1,.98,.83);this.light.specular=new Color3(.18,.18,.16);/* A plain fade with distance: with the physical one nothing of it reached the road from 40 m up. */this.light.falloffType=Light.FALLOFF_STANDARD;/* As wide as the beam in the air, with a soft edge. */this.light.angle=.27;this.light.exponent=330;this.light.intensity=0;this.light.range=180;
 }
 /** `dark` is how dark it is, 0 by day to 1 at night: the search light's cone shows only in the dark. */
 update(state:ReplayAircraft,origin:Vec3,target:Vec3,dark=1){
  this.root.position.set(state.position.x-origin.x,state.position.y-origin.y,state.position.z-origin.z);
  this.root.rotationQuaternion=Quaternion.FromEulerAngles(0,state.heading,state.bankRad);
  this.rotor.rotation.y=state.rotorAngleRad;this.tailRotor.rotation.x=state.rotorAngleRad*4.6;
  // Quick blades: a faint disc, with the blades themselves still just showing as they do to the eye.
  const quick=(state.rotorSpeedRadS??0)/(Math.PI*2)>BLUR_FROM;this.disc.setEnabled(quick);
  const flash=(state.rotorAngleRad*.03)%1;this.skin.glow(this.strobe,flash<.12&&flash>=0?2.2:.12,.03,.02);
  const active=state.searchlight&&state.lineOfSight&&state.phase!=='disabled'&&dark>.15;
  this.beam.setEnabled(active);this.light.intensity=active?8*dark:0;this.beamMaterial.alpha=.28*dark;const lit=active?2.2:0;this.skin.glow(this.lens,lit,lit,lit*.95);
  if(active){
   const start=new Vector3(-.34,-1.02,1.35).applyRotationQuaternion(this.root.rotationQuaternion).addInPlace(this.root.position),end=new Vector3(target.x-origin.x,target.y-origin.y,target.z-origin.z),direction=end.subtract(start),length=direction.length();
   if(length<1){this.beam.setEnabled(false);this.light.intensity=0;return;}
   direction.scaleInPlace(1/length);this.light.position.copyFrom(start);this.light.direction.copyFrom(direction);this.light.range=length+15;
   this.beam.position.copyFrom(start.add(direction.scale(length/2)));this.beam.scaling.set(length/65,length,length/65);
   this.beam.rotationQuaternion=Quaternion.FromUnitVectorsToRef(Vector3.Up(),direction,this.beam.rotationQuaternion??new Quaternion());
   const own=direction.applyRotationQuaternion(Quaternion.Inverse(this.root.rotationQuaternion));this.lamp.rotationQuaternion=Quaternion.FromUnitVectorsToRef(Vector3.Forward(),own,this.lamp.rotationQuaternion??new Quaternion());
  }
 }
 dispose(){if(this.ownsLight)this.light.dispose();this.beam.dispose();this.skin.dispose();this.root.dispose(false);for(const material of this.materials)material.dispose();}
}
