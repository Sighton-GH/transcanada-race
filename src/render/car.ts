import {archLoad} from '../vehicles/crumple';
import {releaseHands} from './driver-motion';
import {rim} from "../vehicles/puncture";
import {cabinLight} from './cabin-style';
import { drawPanel, panelWarning } from './instrument-panel';
import {recessBlade} from './side-duct';
import {bindDriver,driverNodes} from './driver-motion';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {keepGlassDepthPass} from './glass-prepass';
import {Matrix,Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type {Scene} from '@babylonjs/core/scene';
import {dressCarGlass,GLASS_FROM_INSIDE,GLASS_FROM_OUTSIDE} from './car-palette';
import {bodyBender,frameOf} from './body-bend';
import {damageKey,damageZones,mirrorGone,tucked,wheelTilt,type BodyFrame,type DamageZones} from './damage-shape';
import {batchRigMeshes} from './mesh-geometry';
import {setRoughness} from './material-uniforms';
import {carDesign,wheelArchRadius} from './car-design';
import {BODY_FINE,BODY_NEAR,BODY_PLAIN,carShape} from './car-body';
import {buildCanopy} from './car-canopy';
import {buildDriver,buildSeats,buildTub,eyeHeight} from './car-cabin';
import {buildCockpit} from './car-cockpit';
import {buildMirrors,dressFront,dressRear,dressSides,dressTop} from './car-dress';
import {crackLines,CRACKS_FROM,lampsLeft,scuffed,Scratches,setShape} from './broken-parts';
import {CarKit} from './car-kit';
import {surfaceMesh} from './car-surfaces';
import {LooseBumper,tornShapes,type TornShapes} from './loose-bumper';
import {buildWheels} from './car-wheels';
import {carFiller,FILLER_RADIUS_M} from './car-filler';
import {WHEEL_IDS,type VehicleDefinition,type VehicleState} from '../vehicles/types';
export interface CarWeather{rain?:number;wetness:number;wiperActive:boolean;timeS:number;}
export interface CarMirrorSurface{mesh:Mesh;normal:Vector3;up:Vector3;}
/** What a car's lamps show beside its brakes: dipped beam 0 to 1 (by day only the thin running lights), the turn signals and the running lights at the back. */
export interface CarLights{clock?:string;beam:number;left:boolean;right:boolean;/** Share of their glow the tail lamps show (1 where left out): see `tailShare` in vehicle-lights.ts. */tail?:number;}
export const LIGHTS_BY_DAY:CarLights={beam:0,left:false,right:false};
export interface CarVisual{
 illuminate?:ReturnType<typeof cabinLight>;
 root:TransformNode;wheels:{steer:TransformNode;spin:TransformNode;front:boolean;/** Which of the four sprung corners it follows, when that is not its own place in the list. */as?:number}[];paint:PBRMaterial;lamps:PBRMaterial;
 cockpitEye:Vector3;meshes:Mesh[];/** Shapes of what shows where a bumper hangs off. */torn?:TornShapes;/** Room its bodywork takes up, for traffic that is bent to its damage. */frame?:BodyFrame;/** What parts move with besides the wheels, each after what carries it: a motorcycle's lean. */carriers?:TransformNode[];steeringWheel?:TransformNode;mirrorSurfaces?:CarMirrorSurface[];
 update:(state:VehicleState,brake?:boolean,reducedMotion?:boolean)=>void;setWeather?:(weather:CarWeather)=>void;/** Headlamps and signals (docs: the light they throw is the road shader's). */setLights?:(lights:CarLights)=>void;/** The camera is at the driver's eyes: clear glass, and no driver in the way. */setInside?:(inside:boolean)=>void;/** Opens the fuel or charging cover on the car's left (-1) or right (1) by 0 to 1; 0 closes both. */setFiller?:(side:-1|0|1,open:number)=>void;
 /** From now on another copy of the bodywork (actor-visual.ts) is bent to the damage, not the parts made here. */handOverBody?:(bend:(zones:DamageZones)=>void)=>void;
 setEmergency?:(active:boolean,timeS:number,reducedMotion:boolean)=>void;dispose:()=>void;
}
/** Glow of the headlamps, off and on, of the running lights by day and with the headlamps on, and of a turn signal. */
export const BEAM_GLOW=[[.16,.17,.18],[2.1,2.0,1.75]] as const,DAY_GLOW=[.95,1.05,1.15] as const,SIGNAL_GLOW=[[.05,.018,0],[2.1,.85,.03]] as const;
export const signalGlow=(on:boolean):[number,number,number]=>[...SIGNAL_GLOW[on?1:0]];
/** Glow of the headlamps for a beam from 0 (off) to 1. */
/** The line of light by day, less in a damaged front. */
export const daylightGlow=(left:number):[number,number,number]=>[DAY_GLOW[0]*left,DAY_GLOW[1]*left,DAY_GLOW[2]*left];
/** Ordinary cars have a fainter one than racing cars. */
export const ROAD_DAYLIGHT=.53;
export const headlampGlow=(beam:number,/** Share of the light a damaged lamp still gives. */left=1):[number,number,number]=>{const k=Math.min(1,Math.max(0,beam))*left,[off,full]=BEAM_GLOW,dim=Math.max(.15,left);return[(off[0]+(full[0]-off[0])*k)*dim,(off[1]+(full[1]-off[1])*k)*dim,(off[2]+(full[2]-off[2])*k)*dim];};
/** Glow of the tail lamps, running and braking. */
export const RUNNING_GLOW=[.7,.035,.012] as const,BRAKE_GLOW=[2,.035,.012] as const;
export const paintRoughness=(metallic:number,wetness:number)=>.28-Math.max(0,metallic)*.10-wetness*.045,paintCoatRoughness=(wetness:number)=>.11-wetness*.05;
/** Turns, steers and springs the wheels of a car as its state has them, leaning on bent suspension. */
export function poseWheels(def:VehicleDefinition,wheels:CarVisual['wheels'],state:VehicleState,bent=true):void{
 for(let i=0;i<wheels.length;i++){const wheel=wheels[i]!,id=WHEEL_IDS[wheel.as??i]!,ws=state.wheels[id],share=wheel.front?def.frontWeightFraction:1-def.frontWeightFraction;
  wheel.steer.position.y=def.wheelRadiusM-def.cogHeightM+ws.compressionM-def.massKg*9.80665*share/(2*def.springRateNPerM);
  const jam=wheel.front&&state.collapse?archLoad(state.collapse,id.endsWith('Left')):0;
  const tilt=bent?wheelTilt(id,rim(state.damage,id)):null;wheel.steer.rotation.y=(wheel.front?state.steeringAngleRad:0)+(tilt?.toeRad??0)+jam*(id.endsWith("Left")?-.15:.15);wheel.steer.rotation.z=tilt?.camberRad??0;wheel.spin.rotation.x=ws.angleRad;}
}
/** Finishes only the driver wears: left out while the camera is at the driver's eyes. */
export const DRIVER_FINISH=/^(suit|helmet|visor|piping)(-\d+)?$/;
/** Seen through the glass from outside, the dashboard's display is painted this often. */
const SCREEN_FROM_OUTSIDE_S=.5;
/** Angle of the wiper arms at rest, lying along the foot of the glass. */
const WIPER_REST=-1.42;
/** A mirror's glass: a flat pane with rounded corners that faces back. */
function roundedPane(scene:Scene,name:string,width:number,height:number):Mesh{const n=28,positions=[0,0,0],indices:number[]=[],uvs=[.5,.5];for(let i=0;i<n;i++){const a=i/n*Math.PI*2,c=Math.cos(a),s=Math.sin(a),x=Math.sign(c)*Math.abs(c)**.45/2,y=Math.sign(s)*Math.abs(s)**.45/2;positions.push(x*width,y*height,0);uvs.push(x+.5,y+.5);indices.push(0,1+i,1+(i+1)%n);}return surfaceMesh(scene,name,{positions,indices,uvs});}
const clamp=(value:number,min:number,max:number)=>Math.min(max,Math.max(min,value));
/**
 * Original dimensioned surfaces. No manufacturer meshes, logos or design replicas. `detailed` is the player's car, with its
 * cockpit; the others are seen from outside. `level` is the graphics level's detail (quality.ts): 0 and 1 get simpler shapes.
 */
export function createCarVisual(scene:Scene,def:VehicleDefinition,detailed=true,level=5):CarVisual{
 const root=new TransformNode(def.id+'-rig',scene),textures:DynamicTexture[]=[],protectedMeshes=new Set<Mesh>();
 const design=carDesign(def),shape=carShape(def,design),l=def.lengthM,w=def.widthM,h=def.heightM,cog=def.cogHeightM,grade=detailed?(level<2?1:2):level<2?0:1;
 const kit=new CarKit(scene,root,cog,grade),{meshes,materials}=kit,mat=kit.material.bind(kit),local=kit.local.bind(kit);
 const coat=(m:PBRMaterial,strength:number,rough:number)=>{m.clearCoat.isEnabled=true;m.clearCoat.intensity=strength;m.clearCoat.roughness=rough;return m;};
 const paint=coat(mat('paint',def.baseColor,.7,.21),.95,.11),gloss=coat(mat('gloss-black','#07090b',.1,.22),1,.06),lens=coat(mat('lamp-cover','#0b0f14',.25,.16),1,.04);
 const carbon=mat('carbon','#101214',0,.55),dark=mat('dark-opening','#050607',0,.9),rubber=mat('rubber','#101113',0,.86),alloy=mat('wheel-alloy','#929b9e',.9,.25),steel=mat('brake-steel','#697579',.95,.4),glass=mat('glass','#1c3038',0,.075),trim=mat('brushed-trim','#9aa5a8',.88,.28),caliper=mat('caliper',design.accent,.25,.38),lamps=mat('brake-light','#5c0b0a',.1,.2),white=mat('led','#c8d4d6',.12,.17),beam=mat('headlight','#dfe6e8',.35,.12),signal=mat('signal','#a8560f',.1,.2),stripeMat=mat('stripe','#e4e5dc',.2,.26),plate=mat('plate','#e4e6e1',0,.5);
 const cabin=mat('cabin','#0d0f11',0,.86),leather=mat('leather',def.id==='monarch-ss'?'#301e19':def.propulsion==='electric'?'#132427':'#141618',0,.73),suit=mat('suit','#20262c',0,.8),helmet=mat('helmet','#30353a',.16,.42),piping=mat('piping','#d58146',.34,.36),visor=mat('visor','#e29730',.64,.10),ambient=mat('ambient',design.accent,0,.5);
 ambient.emissiveColor=Color3.FromHexString(design.accent).scale(.35);
 dressCarGlass(glass);lamps.emissiveColor.set(...RUNNING_GLOW);white.emissiveColor.set(...DAY_GLOW);beam.emissiveColor.set(...BEAM_GLOW[0]);signal.emissiveColor.set(...SIGNAL_GLOW[0]);
 const finishes={paint,gloss,carbon,dark,trim,steel,lens,led:white,beam,tail:lamps,signal,plate,ink:dark},fittings=mat('cabin-metal','#727779',.78,.34),inside={cabin,leather,accent:caliper,trim:fittings,carbon,suit,piping,helmet,visor,ambient};
 const bodyData=shape.build([BODY_PLAIN,BODY_NEAR,BODY_FINE][grade]!),body=kit.surface('sculpted-body',design.side==='blade'?recessBlade(bodyData,shape.axles[1]+wheelArchRadius(def,false),cog):bodyData,paint,root,true);protectedMeshes.add(body);body.metadata={design:design.name,source:'original-authoring',units:'metres',wheelArchRadiusM:wheelArchRadius(def)};
 kit.onSkin(bodyData);
 // Wheel wells: a dark drum behind each opening with room for the wheel to rise and steer, up against the skin where that is lower.
 for(const [i,axle] of shape.axles.entries())for(const side of [-1,1]){
  const r=wheelArchRadius(def,i===0),deep=r+.075,inner=i===0?.50:.60,y0=def.wheelRadiusM,rows=[2,3,5][grade]!,columns=[8,12,24][grade]!;
  const drum=(u:number,x:number,radius:number)=>{const a=(-.22+1.44*u)*Math.PI,z=axle+Math.cos(a)*radius,y=Math.max(shape.sill(z)+.012,y0+Math.sin(a)*radius);return local(side*x,Math.min(y,shape.topAt(x,z)-.012),z);};
  kit.grid('wheel-well',dark,rows,columns,(u,v)=>{const k=(-.22+1.44*u)*Math.PI,outer=shape.sideX(def.wheelRadiusM+Math.sin(k)*r,axle+Math.cos(k)*r)-.018;return v<=1/rows+1e-9?drum(u,v===0?outer:outer-.004,r+(deep-r)*v*rows):drum(u,outer-.004+(inner-outer+.004)*(v-1/rows)/(1-1/rows),deep);},u=>{const a=(-.22+1.44*u)*Math.PI;return new Vector3(side*.2,-Math.sin(a),-Math.cos(a));});
  kit.grid('wheel-well-wall',dark,2,columns,(u,v)=>{const rim=drum(u,inner,deep);return Vector3.Lerp(rim,local(side*inner,Math.max(shape.sill(axle),y0-deep),axle),v);},()=>new Vector3(side,0,0));
 }
 const {glass:glazing}=buildCanopy(kit,shape,{glass,paint,gloss,carbon,lining:cabin});keepGlassDepthPass(glazing);protectedMeshes.add(glazing);
 buildTub(kit,shape,inside);buildSeats(kit,design.driverX,inside);
 // Black panel under the foot of the windscreen, where the wipers lie.
 const canopy=design.canopy,cabFront=canopy.front*l;
 kit.grid('windscreen-cowl',carbon,[1,2,3][grade]!,[8,12,24][grade]!,(u,v)=>{const x=(2*u-1)*shape.belt(cabFront)*.99,bow=canopy.bow*(1-(x/shape.belt(cabFront))**2),z=cabFront-.10+(bow+.125)*v;return local(x,shape.topAt(x,z)+.0095,z);},()=>Vector3.Up());
 buildDriver(kit,design.driverX,h,inside,detailed);
 dressFront(kit,shape,finishes);dressRear(kit,shape,finishes,def.propulsion!=='electric');dressSides(kit,shape,finishes);dressTop(kit,shape,finishes);

 const stripePatch=(name:string,start:number,end:number,roof=false)=>{for(const side of [-1,1]){const width=w*.041,center=side*w*.032,half=.5;kit.grid(name,stripeMat,[6,12,30][grade]!,2,(u,v)=>{const x=center+(u-.5)*width,z=start+(end-start)*v;if(roof)return local(x,shape.canopyAt(Math.abs(x)/half,z)[1]+.005,z);return kit.on('top',x,z,.0045)??local(x,shape.topAt(x,z)+.0045,z);},()=>Vector3.Up());}};
 stripePatch('hood-vinyl',cabFront+canopy.bow+.03,l*.482);stripePatch('deck-vinyl',-l*.488,canopy.end*l-.03);if(!design.openRoof&&canopy.roofFinish==='paint')stripePatch('roof-vinyl',canopy.rearHeader*l,canopy.header*l-.02,true);
 // The filler over each rear wheel (car-filler.ts): a seam round the cover, and under it a dark opening that shows only while the cover stands open.
 const fillers=(detailed?[-1,1] as const:[]).map(side=>{const seat=(name:string)=>{const node=new TransformNode(name,scene),{position,axis}=carFiller(def,side);node.parent=root;node.position.copyFrom(position);node.rotationQuaternion=Quaternion.FromUnitVectorsToRef(Vector3.Up(),axis,new Quaternion());return node;},r=FILLER_RADIUS_M,ring=(radius:number)=>Array.from({length:25},(_,i)=>new Vector3(Math.cos(i/12*Math.PI)*radius,0,Math.sin(i/12*Math.PI)*radius));
  // The seam lies in the body, so it is made there: it is drawn and bent with the other carbon parts.
  const at=seat('filler-seam'),place=Matrix.Compose(Vector3.One(),at.rotationQuaternion!,at.position);kit.tube('energy-service-seam',ring(r*1.15).map(point=>Vector3.TransformCoordinates(point,place)),.002,carbon,root,3);at.dispose();
  const open=seat('open-filler');const well=kit.add(MeshBuilder.CreateCylinder('energy-service-opening',{diameter:r*2,height:.02,tessellation:24},scene),rubber,open);kit.tube('energy-service-collar',ring(r),.006,steel,open,5).position.y=.006;well.position.y=-.004;
  const hinge=new TransformNode('filler-cover-hinge',scene);hinge.parent=open;hinge.position.set(0,.006,r*1.2);const cover=kit.add(MeshBuilder.CreateCylinder('energy-service-cover',{diameter:r*2.3,height:.008,tessellation:28},scene),paint,hinge);cover.position.z=-r*1.2;open.setEnabled(false);
  return{side,open,hinge};});
 /** Opens the cover on one side (0 closes both). */
 const setFiller=(side:-1|0|1,amount:number)=>{for(const filler of fillers){const open=filler.side===side?clamp(amount,0,1):0;filler.open.setEnabled(open>0);filler.hinge.rotation.x=open*2;}};
 const mirrorSurfaces:CarMirrorSurface[]=[];
 // Aimed as a driver sets them: from the driver's eye each shows the road behind, the outer ones a little to their own side. Facing straight back they showed the sky.
 const eye=new Vector3(design.driverX,eyeHeight(h)-cog,design.driverX===0?-.015:0);
 const aimMirror=(surface:Mesh,at:Vector3,behind:Vector3,standOffM=0)=>{const normal=eye.subtract(at).normalize().add(behind.normalize()).normalize();surface.position.copyFrom(at).addInPlace(normal.scale(standOffM));surface.rotation.set(Math.asin(normal.y),Math.atan2(-normal.x,-normal.z),0);protectedMeshes.add(surface);mirrorSurfaces.push({mesh:surface,normal,up:Vector3.Up()});};
 const mirrorAt=buildMirrors(kit,shape,finishes);
 for(const side of [-1,1] as const){const silver=mat('mirror-silver','#e2e8ea',1,.02),surface=kit.add(roundedPane(scene,'side-mirror-surface',.182,.094),silver);aimMirror(surface,mirrorAt[side],new Vector3(side*.1,-.03,-1),.022);}
 const wheels:CarVisual['wheels']=buildWheels(kit,def,design,{rubber,alloy,steel,caliper});
 let steeringWheel:TransformNode|undefined,screen:DynamicTexture|undefined,lastScreenKey='',lastScreenS=-Infinity;const wipers:TransformNode[]=[];
 if(detailed){
  screen=new DynamicTexture('live-instruments',{width:512,height:256},scene,false);textures.push(screen);const screenMat=mat('cluster-emission','#111c21',0,.8);screenMat.emissiveTexture=screen;screenMat.emissiveColor=Color3.White();screenMat.albedoColor=Color3.Black();screenMat.unlit=true;
  const cockpit=buildCockpit(kit,shape,{...inside,screen:screenMat});steeringWheel=cockpit.steeringWheel;
  const {at,width,height,tilt}=cockpit.display,panel=kit.add(MeshBuilder.CreatePlane('live-display',{width,height},scene),screenMat);panel.position.copyFrom(at);panel.rotation.x=tilt;protectedMeshes.add(panel);
  {
   const headerZ=canopy.header*l,/** Far enough ahead to stand inside the driver's view where the roof ends early. */mirrorZ=Math.max(headerZ+.13,.255),mirrorX=design.driverX+Math.sign(-design.driverX)*Math.min(Math.abs(design.driverX),.66*(mirrorZ-eye.z)),/** Smaller where it is nearer, so that it hides no more of the road. */fit=Math.min(1,mirrorZ/.36),stalkZ=Math.max(headerZ+.012,mirrorZ-.07),roof=shape.roofLine(headerZ),y=Math.min(h*.915,roof-.075,shape.roofLine(mirrorZ+.015)-.012-.034*fit),at=local(mirrorX,y,mirrorZ),mirror=kit.add(roundedPane(scene,'rear-view-mirror',.215*fit,.058*fit),mat('interior-mirror','#e6ebec',1,.02));aimMirror(mirror,at,new Vector3(0,-.012,-1));
   // Its shell, just behind the glass, and the stalk up to the roof.
   const shell=kit.box('rear-view-mirror-frame',[.232*fit,.074*fit,.026],[0,0,0],cabin,{round:.018*fit});shell.position.copyFrom(mirror.position).addInPlace(mirrorSurfaces.at(-1)!.normal.scale(-.0145));shell.rotation.copyFrom(mirror.rotation);
   kit.tube('rear-view-mirror-stalk',[local(mirrorX,y+.01,mirrorZ+.025),local(mirrorX*.8,Math.min(y+.05,shape.roofLine(mirrorZ+.02)-.012),mirrorZ+.02),local(0,shape.roofLine(stalkZ)-.012,stalkZ)],.0075,cabin);
   // Sun visors over the windscreen, under a roof.
   if(!design.openRoof)for(const side of [-1,1])kit.box('sun-visor',[.30,.010,.080],[side*.24,shape.canopyAt(.5,headerZ-.08)[1]-.022,headerZ-.085],leather,{round:.006,turn:[-.10,0,0]});
  }
  // Wipers at rest along the foot of the glass, on the glass itself.
  for(const side of [-1,1]){
   const foot=shape.canopyAt(.28,cabFront-.030),up=shape.canopyAt(.28,cabFront-.17),out=new Vector3(0,-(up[2]-foot[2]),up[1]-foot[1]).normalize().scale(.012);if(out.y<0)out.scaleInPlace(-1);
   const pivot=new TransformNode('wiper-sweep',scene);pivot.parent=root;pivot.position.copyFrom(local(side*foot[0]*1.0+(side<0?-.12:-.10),foot[1],foot[2]).addInPlace(out));pivot.rotation.x=Math.atan2(up[2]-foot[2],up[1]-foot[1]);const arm=new TransformNode('wiper-arm-angle',scene);arm.parent=pivot;arm.rotation.z=WIPER_REST;
   kit.tube('windshield-wiper-arm',[new Vector3(0,0,0),new Vector3(0,.24,-.006),new Vector3(0,.30,0)],.0045,carbon,arm);kit.box('windshield-wiper-blade',[.010,.40,.012],[0,.27,.004],carbon,{parent:arm});kit.cylinder('wiper-spindle',.022,.02,[0,0,0],carbon,{parent:arm,sides:10,turn:[Math.PI/2,0,0]});wipers.push(arm);}
 }
 const cockpitEye=eye;let previousPaint='',previousWheel='',previousMetal=-1,previousStripe=false,wetness=0,indoors=false;
 let panelLights:CarLights=LIGHTS_BY_DAY;
 const updateScreen=(state:VehicleState)=>{if(!screen)return;const speed=Math.round(Math.abs(state.speedMps)*3.6),rpm=Math.round(state.engineRpm/25)*25,energy=def.propulsion==='electric'?Math.round(state.batteryKwh/def.batteryCapacityKwh*100):Math.round(state.fuelL/def.fuelCapacityL*100),nitro=Math.round(state.nitro),temperature=Math.round(state.temperatureC??20),
  gear=state.speedMps<-.5?'R':state.gear===0?'N':String(state.gear),warning=panelWarning(state,energy),
  {clock='--:--',left,right}=panelLights,key=[speed,rpm,gear,energy,nitro,temperature,clock,warning,left,right].join(':');if(key===lastScreenKey)return;if(state.elapsedS>lastScreenS&&state.elapsedS-lastScreenS<(indoors?1/15:SCREEN_FROM_OUTSIDE_S))return;lastScreenKey=key;lastScreenS=state.elapsedS;
  drawPanel(screen,def,design.accent,speed,gear,rpm,energy,nitro,temperature,clock,warning,left,right);
 };
 // Damage shape (damage-shape.ts): directional crumple, side dents, torn bumpers, bent wheels.
 const frame=frameOf([bodyData.positions],def);
 const torn:TornShapes={front:tornShapes(kit,shape,'front',frame),rear:tornShapes(kit,shape,'rear',frame)};
 const bumpers=(['front','rear'] as const).map(end=>new LooseBumper(scene,root,end,torn[end],(mesh,part)=>{mesh.material=part==='bumper'?paint:dark;meshes.push(mesh);}));
 const released=new Float64Array(6).fill(-1);
 const partTurns=Array.from({length:6},()=>new Quaternion());
 const attached=wheels.map(w=>w.steer.position.clone());
 const inverseCar=new Quaternion(),fragment=new Quaternion(),offset=new Vector3();
 let vehicle:VehicleState;
 const release=(part:TransformNode,index:number,amount:number,clock:number,side:number)=>{
   if(amount<.86){if(released[index]>=0&&index<4)part.setEnabled(true);released[index]=-1;return;}
   const a=vehicle.damage.loose,k=index*7;
   if(a&&Math.hypot(a[k+3],a[k+4],a[k+5],a[k+6])>.5){
     released[index]=clock;
     const p=vehicle.position,r=vehicle.rotation;
     offset.set(a[k]-p.x,a[k+1]-p.y,a[k+2]-p.z);
     part.setEnabled(offset.lengthSquared()<360000);
     if(r)inverseCar.set(-r.x,-r.y,-r.z,r.w);
     else Quaternion.RotationYawPitchRollToRef(-vehicle.heading,0,0,inverseCar);
     offset.rotateByQuaternionToRef(inverseCar,part.position);
     fragment.set(a[k+3],a[k+4],a[k+5],a[k+6]);
     inverseCar.multiplyToRef(fragment,part.rotationQuaternion=partTurns[index]);
     if(index<4)wheels[index].spin.rotation.x=0;
     return;
   }
   if(released[index]<0)released[index]=clock;
   const t=Math.max(0,clock-released[index]);
   part.setEnabled(t<1.6);
   if(index<4){
    part.position.x=side*(def.trackM*.5+1.6*t);
    part.position.y=def.wheelRadiusM-def.cogHeightM+Math.max(0,2*t-4.905*t*t);
    part.rotation.z=side*Math.min(1.45,.16+t*2);
   }else{
    part.position.y=frame.minY+.07+Math.max(0,1.8*t-4.905*t*t);
    part.position.z=side*(def.lengthM*.5+t*2);
    part.rotation.x=side*t*3;
   }
 };
 const sideGlass=meshes.filter(mesh=>mesh.name==='side-mirror-surface').map(mesh=>({mesh,at:mesh.position.clone()}));
 let previousShape='';/** Bends the parts made here; until another copy takes over. */
 let bend:((zones:DamageZones)=>void)|null=null;
 let hit:DamageZones={front:0,rear:0,left:0,right:0,body:0},worn=0,lit=0,tail=1;
 const dull=()=>{setRoughness(paint,paintRoughness(previousMetal,wetness)+.30*worn);paint.clearCoat.intensity=.95-.62*worn;paint.clearCoat.roughness=paintCoatRoughness(wetness)+.25*worn;};
 /** Cracks in the screen at an end that was hit hard, gone again once it is repaired. */
 const crack=(end:'front'|'rear',shown:boolean)=>{const name=`cracked-${end}-screen`,made=meshes.find(mesh=>mesh.name===name);if(made||!shown){made?.setEnabled(shown);return;}const lines=crackLines({positions:glazing.getVerticesData(VertexBuffer.PositionKind)!,indices:glazing.getIndices()!},end,def.id.length*7919+def.id.charCodeAt(0));if(lines){
  const ink=kit.material(name+'-ink','#d4e4ec',.02,.5);
  ink.backFaceCulling=false;
  kit.surface(name,lines,ink);
 }};
 /** Streaks of bare metal on a side that something rubbed along. */
 let scratches:Scratches|null=null;
 const scratch=(side:-1|1,zones:DamageZones)=>{
  const name=`cracked-${side<0?'left':'right'}-paint`,made=meshes.find(mesh=>mesh.name===name);if(!zones.dents){made?.setEnabled(false);return;}
  const data=(scratches??=new Scratches(bodyData.positions,bodyData.indices,frame,def.id.length*104729+def.id.charCodeAt(1))).on(side,zones);if(!data){made?.setEnabled(false);return;}
  if(made){made.setEnabled(true);setShape(made,data);}else kit.surface(name,data,plate);
 };
 const updateDamage=(damage:VehicleState['damage'])=>{const zones=damageZones(damage),key=damageKey(zones);if(key===previousShape)return;previousShape=key;bend?.(zones);hit=zones;worn=scuffed(zones);dull();crack('front',zones.front>CRACKS_FROM);crack('rear',zones.rear>CRACKS_FROM);scratch(-1,zones);scratch(1,zones);
  for(const glass of sideGlass){const gone=mirrorGone(zones,glass.at.x);if(detailed)glass.mesh.setEnabled(!gone);else if(gone)glass.mesh.position.fromArray(tucked(frame,glass.at.x,glass.at.z));else glass.mesh.position.copyFrom(glass.at);}
  for(const {side,open} of fillers)open.position.copyFrom(carFiller(def,side,damage).position);
  for(const bumper of bumpers)bumper.pose(zones,frame);};
 /** The airbag in the wheel, made when it goes off: it fills in 40 ms and hangs down after a quarter of a second. */
 let bag:Mesh|undefined;
 /** Woven cloth: white, without any shine. */
 const cloth=()=>{const m=kit.material('airbag-cloth','#e6e3db',0,1);m.metallicF0Factor=0;return m;};
 const cushion=(age:number)=>{
  if(!steeringWheel||age<0&&!bag)return;
  bag??=kit.oval('driver-cushion',[.46,.44,.28],[0,0,-.14],cloth(),{parent:steeringWheel,segments:12});
  bag.setEnabled(age>=0);
  if(age<0)return;
  const inflate=Math.max(.01,Math.min(1,age*25)),sag=Math.min(1,Math.max(0,age-.25));
  bag.scaling.set(.46*inflate,.44*inflate,.28*inflate*(1-.72*sag));bag.position.y=-.17*sag;
 };
 const update=(state:VehicleState,brake=false,reducedMotion=false)=>{
  const fired=state.collapse?.airbagS;cushion(fired===undefined?-1:Math.max(0,state.elapsedS-fired));
if(state.cosmetics.paint!==previousPaint){previousPaint=state.cosmetics.paint;paint.albedoColor.copyFrom(Color3.FromHexString(previousPaint));if(!detailed){helmet.albedoColor.copyFrom(paint.albedoColor);suit.albedoColor.copyFrom(paint.albedoColor);piping.albedoColor.copyFrom(Color3.FromHexString('#152234'));}}if(state.cosmetics.wheelColor!==previousWheel){previousWheel=state.cosmetics.wheelColor;alloy.albedoColor.copyFrom(Color3.FromHexString(previousWheel));}if(state.cosmetics.metallic!==previousMetal){previousMetal=state.cosmetics.metallic;paint.metallic=previousMetal;dull();}if(state.cosmetics.stripe!==previousStripe){previousStripe=state.cosmetics.stripe;for(const stripe of stripes)stripe.setEnabled(previousStripe);}
  vehicle=state;
  for(let i=0;i<6;i++)if(released[i]>=0){
    const node=i<4?wheels[i].steer:bumpers[i-4].pivot;
    node.rotationQuaternion=null;
    if(i<4)node.position.copyFrom(attached[i]);
  }
  poseWheels(def,wheels,state);
  {
    for(let i=0;i<Math.min(4,wheels.length);i++){
     const node=wheels[i].steer;
     if(wheels[i].front&&released[i]<0)node.position.z=attached[i].z-Math.min(.24,(state.collapse?.front??0)*.4);
     if(released[i]>=0)node.position.x=(i%2?1:-1)*def.trackM*.5;
     release(node,i,Math.min(rim(state.damage,WHEEL_IDS[i]),state.damage.structure*1.4),state.elapsedS,i%2?1:-1);
    }
  }
  if(steeringWheel)steeringWheel.rotation.z=-state.steeringAngleRad*10.5;poseDriver?.(-state.steeringAngleRad*10.5,-state.accelerationMps2,reducedMotion,
   state.collapse?.airbagS===undefined?0:releaseHands(state.elapsedS-state.collapse.airbagS));{updateDamage(state.damage);
   {
    release(bumpers[0].pivot,4,hit.front,state.elapsedS,1);
    release(bumpers[1].pivot,5,hit.rear,state.elapsedS,-1);
   }
   const [r,g,b]=brake?BRAKE_GLOW:RUNNING_GLOW,left=lampsLeft(hit.rear)*tail;lamps.emissiveColor.set(r*left,g*left,b*left);beam.emissiveColor.set(...headlampGlow(lit,lampsLeft(hit.front)));white.emissiveColor.set(...daylightGlow(lampsLeft(hit.front)));}updateScreen(state);};
 const setWeather=(weather:CarWeather)=>{wetness=clamp(weather.wetness,0,1);dull();const angle=weather.wiperActive?WIPER_REST+(Math.sin(weather.timeS*Math.PI*2*.68-Math.PI/2)+1)*.72:WIPER_REST;for(const arm of wipers)arm.rotation.z=angle;};
 if(!detailed)for(const mesh of meshes)if(mesh.name.startsWith('helmet-panel-'))protectedMeshes.add(mesh);
 const carriers=driverNodes(kit),poseDriver=bindDriver(carriers);
 batchRigMeshes(meshes,protectedMeshes);
 // Vinyl panels share a material, parent and visibility switch.
 const stripes=meshes.filter(mesh=>mesh.material===stripeMat);
 for(const vinyl of stripes){
  if(stripes.length===1)vinyl.name='body-vinyl';
  vinyl.setEnabled(false);protectedMeshes.add(vinyl);
 }
 bend=bodyBender(root,meshes,body,frame,protectedMeshes);
 if(screen)updateScreen({speedMps:0,engineRpm:def.idleRpm,batteryKwh:def.batteryCapacityKwh,fuelL:def.fuelCapacityL,nitro:100,gear:1,elapsedS:0,limiterEnabled:false,cruiseActive:false} as VehicleState);
 const crew=meshes.filter(mesh=>mesh.parent?.name!=='grip'&&mesh.parent?.name!=='forearm'&&DRIVER_FINISH.test(mesh.material!.name));
 const setInside=(inside:boolean)=>{indoors=inside;for(const mesh of crew)if(!mesh.isDisposed())mesh.setEnabled(!inside);glass.alpha=inside?GLASS_FROM_INSIDE:GLASS_FROM_OUTSIDE;};
 const setLights=(lights:CarLights)=>{panelLights=lights;lit=lights.beam;tail=lights.tail??1;beam.emissiveColor.set(...headlampGlow(lit,lampsLeft(hit.front)));const [r,g,b]=SIGNAL_GLOW[lights.left||lights.right?1:0];signal.emissiveColor.set(r,g,b);};
 let disposed=false;return{illuminate:detailed?cabinLight(leather,fittings,carbon,glass,()=>bag?.material as PBRMaterial|undefined):undefined,root,carriers,wheels,paint,lamps,cockpitEye,meshes,torn,steeringWheel,mirrorSurfaces,update,setWeather,setFiller,setInside,setLights,handOverBody:take=>{bend=take;},dispose:()=>{if(disposed)return;disposed=true;for(const texture of textures)texture.dispose();root.dispose(false);for(const m of materials)m.dispose();}};
}

