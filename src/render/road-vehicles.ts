import {roadDebris} from './car-debris';
import {createRig} from './road-rigs';
import {isRig} from '../vehicles/traffic-rigs';
import {bindDriver,driverNodes} from './driver-motion';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Scene} from '@babylonjs/core/scene';
import type {VehicleDefinition} from '../vehicles/types';
import {bodyBender,frameOf} from './body-bend';
import {BRAKE_GLOW,daylightGlow,headlampGlow,ROAD_DAYLIGHT,paintCoatRoughness,paintRoughness,poseWheels,RUNNING_GLOW,SIGNAL_GLOW,signalGlow,type CarVisual} from './car';
import {lampsLeft,scuffed} from './broken-parts';
import {CarKit} from './car-kit';
import {ROAD_GLASS_ALPHA} from './car-palette';
import {damageZones} from './damage-shape';
import {emergencyGlow} from './emergency-glow';
import {batchRigMeshes} from './mesh-geometry';
import {createMotorcycleVisual} from './police-motorcycle';
import {dressPolice} from './police-dress';
import {buildRoadCar,type RoadMaterials} from './road-car';
import {tow} from '../trials/pack-5';
import {buildRoadHeavy} from './road-heavy';
import {roadModels} from './road-models';

/** Glow of the small amber lamps of a truck or coach, by day and with its headlamps on. */
export const markerGlow=(on:boolean):[number,number,number]=>on?[1.1,.50,.04]:[.10,.045,.004];
/** How metallic the paint of ordinary cars is; the state's own value is the racers'. */
export const ROAD_PAINT_METAL=.45;
/** People at the wheel: their colours differ from model to model. */
const SHELLS=['#dce2e1','#862f28','#267294','#ae913e','#454b52'],COATS=['#2b3a4a','#57332f','#35463a','#6b6458','#22242a','#7c3f2b'];
/**
 * Ordinary traffic and police cars, with proportions of everyday vehicles and nobody's design or badge. `model` picks one of
 * the class's models (road-models.ts); `level` is the graphics level's detail: 0 and 1 get simpler shapes, with solid dark glass.
 */
export function createRoadVehicleVisual(scene:Scene,def:VehicleDefinition,model=0,level=5):CarVisual{
 if(!def.bodyStyle||def.bodyStyle==='hypercar')throw new Error('An ordinary body definition is required');
 if(isRig(def.id)||def.id==='traffic-bike')return createRig(scene,def,level);
 if(def.bodyStyle==='motorcycle')return createMotorcycleVisual(scene,def,level);
 const root=new TransformNode(def.id+'-rig',scene),simple=level<2,kit=new CarKit(scene,root,def.cogHeightM,simple?0:1),{meshes}=kit,mat=kit.material.bind(kit),chosen=roadModels(def)[model]??roadModels(def)[0]!;
 const coat=(m:PBRMaterial,strength:number,rough:number)=>{m.clearCoat.isEnabled=true;m.clearCoat.intensity=strength;m.clearCoat.roughness=rough;return m;};
 let seed=0;for(const c of def.id+chosen.id)seed=seed*31+c.charCodeAt(0)>>>0;
 const police=def.emergencyRole==='police'||def.id.startsWith('aid-'),paint=coat(mat('paint',def.baseColor,ROAD_PAINT_METAL,paintRoughness(ROAD_PAINT_METAL,0)),.95,paintCoatRoughness(0)),gloss=coat(mat('gloss-black','#07090b',.1,.22),1,.06),lens=coat(mat('lamp-cover','#0b0f14',.25,.14),1,.04);
 const glass=mat('glass','#06090b',0,.07),left=mat('signal-left','#a8560f',.1,.2),right=mat('signal','#a8560f',.1,.2),beam=mat('headlight','#dfe6e8',.35,.12),led=mat('led','#c8d4d6',.12,.17),tail=mat('brake-light','#5c0b0a',.1,.2),marker=mat('marker','#a8560f',.1,.25);
 const pressed=chosen.kind==='car'?chosen.wheel==='steel':chosen.body==='cabover-camper';
 const m:RoadMaterials={paint,gloss,lens,glass,beam,led,tail,marker,signals:side=>side<0?left:right,dark:mat('dark-opening','#050607',0,.9),trim:mat('brushed-trim','#9aa5a8',.88,.28),plastic:mat('trim-plastic','#15181a',0,.72),rubber:mat('rubber','#101113',0,.88),alloy:pressed?mat('wheel-alloy',police?'#24282b':'#6f7678',.55,.5):mat('wheel-alloy',police?'#2b2f33':'#8a9396',.8,.36),
  plate:mat('plate','#e4e6e1',0,.5),white:mat('white-panel','#dfe2df',.05,.42),cabin:mat('cabin','#0d0f11',0,.86),seat:mat('leather','#1d2023',0,.72),visor:mat('road-visor','#142735',.35,.12),helmet:mat('road-helmet',police?'#eef1ec':SHELLS[seed%SHELLS.length]!,0,.32),coat:mat('jacket',police?'#141c26':COATS[(seed>>>8)%COATS.length]!,0,.85)};
 tail.emissiveColor.set(...RUNNING_GLOW);led.emissiveColor.set(...daylightGlow(ROAD_DAYLIGHT));beam.emissiveColor.set(...headlampGlow(0));for(const s of [left,right])s.emissiveColor.set(...SIGNAL_GLOW[0]);marker.emissiveColor.set(...markerGlow(false));
 if(!simple){glass.alpha=ROAD_GLASS_ALPHA;glass.backFaceCulling=false;}
 const built=chosen.kind==='car'?buildRoadCar(kit,def,chosen,m):buildRoadHeavy(kit,def,chosen,m,level),apart=new Set<Mesh>([built.body,...(built.glass&&!simple?[built.glass]:[])]);
 const blue=police?mat('waypoint-blue','#123f7c',.1,.2):null,red=police?mat('waypoint-red','#7c1510',.1,.2):null;
 if(police&&chosen.kind!=='car'){
  if(def.id==='aid-fire'){
   for(const x of [-.32,.32])kit.box('ladder-rail',[.06,.09,5.5],[x,def.heightM+.085,-1.5],gloss);
   for(let i=0;i<14;i++)kit.box('ladder-rung',[.64,.05,.05],[0,def.heightM+.08,-4+i*.38],led);
  }
  if(tow==='now'&&def.id==='aid-ambulance')for(const side of [-1,1]){
   kit.box('medical-stripe',[.032,.27,def.lengthM*.76],[side*def.widthM*.5,def.heightM*.4,0],right);
  }
  if(tow==='now'&&def.id==='aid-tow')for(const side of [-1,1])kit.box('recovery-arm',[.12,.16,1.05],[side*.56,.48,-def.lengthM*.5],gloss,{turn:[-.24,0,0]});
  // The police's own trucks carry their band and name on their sloped sides (road-heavy.ts), and their beacons on a lower roof.
  const own=chosen.body==='tactical'||chosen.body==='armoured',[beaconY,beaconZ]=chosen.body==='tactical'?[2.965,.55]:chosen.body==='armoured'?[2.145,.95]:[def.heightM+.065,0];
  for(const side of [-1,1]){
   apart.add(kit.box('beacon',[.54,.14,.25],[side*.28,beaconY,beaconZ],side<0?blue!:red!));
   if(!own&&(tow==="now"||!def.id.startsWith("aid-")))kit.box('response-band',[.026,.18,def.lengthM*.62],[side*def.widthM*.5,def.heightM*.57,-.5],led);
  }
 }
 if(police&&chosen.kind==='car')for(const lamp of dressPolice(kit,def,chosen,built,{...m,stripe:mat('livery','#1f6f8c',.2,.35),blue:blue!,red:red!}))apart.add(lamp);
 const frame=frameOf(meshes.filter(mesh=>mesh.parent===root&&mesh!==built.glass).map(mesh=>{const p=mesh.getVerticesData(VertexBuffer.PositionKind)!,box=mesh.getBoundingInfo().boundingBox;return mesh.position.lengthSquared()?[...box.minimum.add(mesh.position).asArray(),...box.maximum.add(mesh.position).asArray()]:p;}),def);
 const carriers=driverNodes(kit),poseDriver=bindDriver(carriers);
 for(const m of meshes)if(/bumper/.test(m.name))apart.add(m);
 if(!simple){
  const cab=def.id.startsWith('aid-')?def.lengthM/2-1.34:def.lengthM*.12;
  kit.box('exit-door',[.06,.66,1.04],[-def.widthM*.5,def.id.startsWith('aid-')?1.39:.78,cab],paint);
 }
 const gear=meshes.filter(x=>/^(exit-door|rescue-door|tilting-bed|wheel-yoke)$/.test(x.name));
 const moving=(simple?[]:gear).map(part=>{
  apart.add(part);
  const pivot=new TransformNode(part.name,scene);
  pivot.parent=root;pivot.position.copyFrom(part.position);part.position.setAll(0);part.parent=pivot;
  carriers.push(pivot);return pivot;
 });
 batchRigMeshes(meshes,apart);
 // The lamps of the light bar and the glass keep meshes of their own, and still bend with the roof.
 const bend=bodyBender(root,meshes,built.body,frame,new Set(built.glass&&!simple?[built.glass]:[])),{wheels}=built;let shape='',colour='',disposed=false,wetness=0,worn=0,front=0,rear=0,lit=0;
 const shine=()=>{paint.roughness=paintRoughness(ROAD_PAINT_METAL,wetness)+.30*worn;paint.clearCoat.intensity=.95-.62*worn;paint.clearCoat.roughness=paintCoatRoughness(wetness)+.25*worn;};
 const debris=roadDebris(root,kit,def,wheels,paint);
 return{root,carriers,wheels,paint,lamps:tail,meshes,cockpitEye:built.eye,frame,
  update(state,brake=false,reducedMotion=false){
   poseEquipment(moving,state,def);
   poseDriver?.(-state.steeringAngleRad*10.5,-state.accelerationMps2,reducedMotion);
   if(state.cosmetics.paint!==colour){colour=state.cosmetics.paint;paint.albedoColor=Color3.FromHexString(colour);}
   poseWheels(def,wheels,state);debris?.(state);
   const zones=damageZones(state.damage),key=[zones.body,zones.front,zones.rear,zones.left,zones.right].map(v=>Math.round(v*400)).join(':')+(zones.dents?.join(',')??'');if(key!==shape&&(shape!==''||key!=='0:0:0:0:0')){shape=key;bend(zones);worn=scuffed(zones);front=zones.front;rear=zones.rear;shine();}
   const [r,g,b]=brake?BRAKE_GLOW:RUNNING_GLOW,left=lampsLeft(rear);tail.emissiveColor.set(r*left,g*left,b*left);beam.emissiveColor.set(...headlampGlow(lit,lampsLeft(front)));led.emissiveColor.set(...daylightGlow(ROAD_DAYLIGHT*lampsLeft(front)));
  },
  setWeather(weather){const wet=Math.min(1,Math.max(0,weather.wetness));if(wet===wetness)return;wetness=wet;shine();},
  setLights(lights){lit=lights.beam;beam.emissiveColor.set(...headlampGlow(lit,lampsLeft(front)));left.emissiveColor.set(...signalGlow(lights.left));right.emissiveColor.set(...signalGlow(lights.right));marker.emissiveColor.set(...markerGlow(lights.beam>.5));},
  ...(police?{setEmergency(active:boolean,timeS:number,reducedMotion:boolean){const glow=emergencyGlow(active,timeS,reducedMotion);blue!.emissiveColor.set(...glow.blue);red!.emissiveColor.set(...glow.red);}}:{}),
  dispose(){if(disposed)return;disposed=true;root.dispose(false);for(const material of kit.materials)material.dispose();},
 };
}

export function poseEquipment(gear:readonly TransformNode[],state:import('../vehicles').VehicleState,def:VehicleDefinition){
   for(const part of gear){
    const t=state.loading??0;
    if(part.name==='exit-door'){
     const angle=(state.doorAngle??0)*1.12;
     part.scaling.setAll(angle>.01?1:.00001);
     part.rotation.y=angle;part.position.x=-def.widthM/2-.52*Math.sin(angle);
     part.position.z=(def.id.startsWith('aid-')?def.lengthM/2-1.34:def.lengthM*.12)+.52*(1-Math.cos(angle));
    }else if(part.name==='rescue-door'){
     const side=Math.sign(part.position.x),angle=(state.rearOpen??0)*1.68;
     part.rotation.y=-side*angle;
     part.position.x=side*def.widthM*(2-Math.cos(angle))/4;
     part.position.z=-def.lengthM/2-Math.sin(angle)*def.widthM/4;
    }else if(part.name==='wheel-yoke')part.position.y=.23-def.cogHeightM+.54*Math.max(0,(t-.72)/.28);
    else if(tow==='a'){
     const tilt=Math.min(1,t*4,Math.max(0,(1-t)/.28));
     part.rotation.x=-.29*tilt;
     part.position.z=-1.16-1.3*tilt;
    }
   }
}
