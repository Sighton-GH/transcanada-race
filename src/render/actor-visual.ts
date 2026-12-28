import {poseEquipment} from './road-vehicles';
import {RESPONSE_FLEET,SERVICE_FLEET} from "../vehicles/npc-definitions";
import {poseRig,springWheels} from './road-rigs';
import {trials} from '../trials/pack-1'
import {isMobileDevice} from '../app/device'
import {fitsVelocityPalette} from './history-weight'
import {isRig} from '../vehicles/traffic-rigs';
import { finishes } from './look/car-film';
import {bindDriver} from './driver-motion';
import {RIVAL_MARKS} from './rival-gear';
import {CreateBox} from '@babylonjs/core/Meshes/Builders/boxBuilder';
import {Matrix,Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {Bone} from '@babylonjs/core/Bones/bone';
import {Skeleton} from '@babylonjs/core/Bones/skeleton';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {BoundingInfo} from '@babylonjs/core/Culling/boundingInfo';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Scene} from '@babylonjs/core/scene';
import type {VehicleDefinition,VehicleState} from '../vehicles/types';
import {partSize,type DetailLevel} from './actor-detail';
import {BRAKE_GLOW,createCarVisual,daylightGlow,DRIVER_FINISH,ROAD_DAYLIGHT,headlampGlow,signalGlow,paintRoughness,paintCoatRoughness,poseWheels,RUNNING_GLOW,type CarLights,type CarVisual,type CarWeather} from './car';
import {crackLines,CRACKS_FROM,lampsLeft,scuffed,Scratches,setShape} from './broken-parts';
import {CarPalette,PALETTE_COLUMNS,type Finish} from './car-palette';
import {frameOf} from './body-bend';
import {damageKey,damageZones,deformBody,looseBumper,mirrorGone,raiseParts,tucked,type BodyFrame} from './damage-shape';
import {LooseBumper,type TornShapes} from './loose-bumper';
import type {FarSource} from './distant-car';
import {keepGlassDepthPass} from './glass-prepass';
import {emergencyGlow} from './emergency-glow';
import {poseMotorcycle} from './police-motorcycle';
import {roadModels} from './road-models';
import {createRoadVehicleVisual,markerGlow,ROAD_PAINT_METAL} from './road-vehicles';

/** A rival, a traffic car or a police car as drawn. */
export interface ActorVisual extends Pick<CarVisual,'root'|'meshes'|'wheels'|'update'|'setWeather'|'setLights'|'setEmergency'|'dispose'>{skin:CarSkin;}

/** What a run of vertices moves with: the car itself (0) or one of its nodes (1 and up). */
interface Node{name:string;parent:number;position:Vector3;}
type Indices=Uint16Array|Uint32Array;
interface Part{name:string;column:number;node:number;start:number;count:number;/** 0 lamps, 1 always drawn, 2 trim, 3 small. */size:0|1|2|3;indices:Indices;
 /** Drawn only from some way off: 1 solid dark glass in place of the see-through glass and who sits behind it, 2 the whole vehicle in simpler shapes. */far:0|1|2;/** Body stripes are drawn only on cars that have them. */stripe:boolean;/** The driver, whom the driver's own eyes do not see. */crew:boolean;
 /** Bends with the bodywork: vertex by vertex, or (when it has a place of its own) as a whole. */bends:'skin'|'vertices'|'whole'|/** A mirror's glass: stays, or goes with the mirror. */'mirror'|null;origin:Vector3;}
interface Template{coated:boolean;nodes:Node[];parts:Part[];finishes:Finish[];columns:Map<string,number>;positions:Float32Array;normals:Float32Array;nodeOf:Float32Array;min:Vector3;max:Vector3;frame:BodyFrame|null;order?:SkinOrder;}
interface ActorTemplate extends Template{wheelNodes:{steer:number;spin:number;front:boolean;as?:number}[];glass:VertexData|null;/** What shows where a bumper hangs off, at each end. */torn:TornShapes|null;/** The cracked screens, made when one first breaks. */cracks:Partial<Record<'front'|'rear',VertexData|null>>;scratches?:Scratches;}
/** Built once for each kind of car: making its surfaces takes tens of milliseconds, which used to fall on the frame a car appeared in. */
const templates=new Map<string,ActorTemplate>();
const isRoadVehicle=(def:VehicleDefinition)=>!!def.bodyStyle&&def.bodyStyle!=='hypercar';
/** Lamps are drawn at any distance: a police car's flashing lights have to be seen from far behind. */
const LAMPS=/^(brake-light|led|headlight|signal|signal-left|marker|road-tail-lights|waypoint-(blue|red))$/,plainName=(name:string)=>name.replace(/-\d+$/,'');

function finishOf(material:PBRMaterial):Finish{
 const {albedoColor:a,emissiveColor:e,clearCoat:c}=material;
 return{albedo:[a.r,a.g,a.b],metallic:material.metallic??0,roughness:material.roughness??1,glow:[e.r,e.g,e.b],coat:c.isEnabled?[c.intensity,c.roughness]:[0,0]};
}
/** Gathers the parts of a car that was built separately: `nodes` are what they move with, each after its parent; anything else hangs on `root`. */
function gather(id:string,root:TransformNode,meshes:readonly Mesh[],nodes:readonly TransformNode[],coated:boolean,def:VehicleDefinition,/** The same vehicle in simpler shapes, for far away. */plain:CarVisual|null=null):Template{
 const simple=new Set(plain?.meshes),twins=plain?.wheels.flatMap(wheel=>[wheel.steer,wheel.spin])??[];
 const result:Template={coated,nodes:nodes.map(node=>({name:node.name,parent:nodes.indexOf(node.parent as TransformNode)+1,position:node.position.clone()})),
  parts:[],finishes:[],columns:new Map(),positions:new Float32Array(0),normals:new Float32Array(0),nodeOf:new Float32Array(0),min:new Vector3(Infinity,Infinity,Infinity),max:new Vector3(-Infinity,-Infinity,-Infinity),frame:null};
 root.computeWorldMatrix(true);const toRoot=Matrix.Invert(root.getWorldMatrix()),positions:number[]=[],normals:number[]=[],nodeOf:number[]=[],at=new Vector3();
 for(const mesh of meshes){
  if(mesh.name.startsWith('released-panel'))continue;
  const material=mesh.material as PBRMaterial,name=plainName(material.name),p=mesh.getVerticesData(VertexBuffer.PositionKind)!,n=mesh.getVerticesData(VertexBuffer.NormalKind)!,order=mesh.getIndices()!;
  let column=result.columns.get(name);
  if(column===undefined){column=result.finishes.length;if(column>=PALETTE_COLUMNS)throw new Error(`Too many finishes on ${id}`);result.finishes.push(finishOf(material));result.columns.set(name,column);}
  const parent=mesh.parent as TransformNode,fixed=parent===root||parent===plain?.root,node=fixed?0:nodes.indexOf(parent)+1||twins.indexOf(parent)+1;if(!fixed&&!node)throw new Error(`Unexpected part ${mesh.name}`);
  const world=mesh.computeWorldMatrix(true).multiply(toRoot),own=mesh.getWorldMatrix().multiply(Matrix.Invert(parent.computeWorldMatrix(true))),start=positions.length/3,sides=material.backFaceCulling?1:2,turned=own.determinant()<0,facing=Matrix.Transpose(Matrix.Invert(own));
  for(let side=0;side<sides;side++)for(let i=0;i<p.length;i+=3){
   Vector3.TransformCoordinatesFromFloatsToRef(p[i]!,p[i+1]!,p[i+2]!,own,at);positions.push(at.x,at.y,at.z);
   Vector3.TransformCoordinatesFromFloatsToRef(p[i]!,p[i+1]!,p[i+2]!,world,at);result.min.minimizeInPlace(at);result.max.maximizeInPlace(at);
   // A squashed part's faces turn the other way from its shape.
   Vector3.TransformNormalFromFloatsToRef(n[i]!,n[i+1]!,n[i+2]!,facing,at);at.normalize();normals.push(at.x,at.y,at.z);nodeOf.push(node);
  }
  // A part seen from both sides has its faces twice, turned over, with the same normals: as it is lit without culling.
  const count=p.length/3,indices=new Uint32Array(order.length*sides);
  for(let side=0;side<sides;side++)for(let i=0;i<order.length;i+=3){const flip=turned!==side>0,first=start+side*count,at=side*order.length+i;indices[at]=first+order[i]!;indices[at+1]=first+order[i+(flip?2:1)]!;indices[at+2]=first+order[i+(flip?1:2)]!;}
  // A small wheel is still structural. Without its dish the tyre is a hollow ring.
  const wheelFace=mesh.name==="road-wheel"||mesh.name==="wheel-back"||mesh.name==="road-tyre";
  const size=partSize(mesh),stripe=name==='stripe',body=mesh.name==='sculpted-body',still=mesh.position.lengthSquared()===0&&!mesh.rotationQuaternion&&mesh.rotation.lengthSquared()===0&&mesh.scaling.equalsToFloats(1,1,1);
  result.parts.push({name:mesh.name,column,node,start,count:count*sides,size:LAMPS.test(name)?0:wheelFace?1:name==='piping'?2:!isRoadVehicle(def)&&(DRIVER_FINISH.test(name)||parent.name==='rival-rim')?1:size==='large'?1:size==='trim'?2:3,indices,far:simple.has(mesh)?2:mesh.name==='far-glazing'?1:0,stripe,crew:DRIVER_FINISH.test(name)&&parent.name!=='grip'&&parent.name!=='forearm',
   bends:def.bodyStyle==='motorcycle'||node||stripe?null:mesh.name==='side-mirror-surface'?'mirror':body?'skin':still?'vertices':'whole',origin:mesh.position.clone()});
 }
 result.parts.sort((a,b)=>a.size-b.size);
 result.positions=Float32Array.from(positions);result.normals=Float32Array.from(normals);result.nodeOf=Float32Array.from(nodeOf);
 skinOrder(result,false,true);
 return result;
}
const bodyFrame=(def:VehicleDefinition,body:Mesh):BodyFrame=>frameOf([body.getVerticesData(VertexBuffer.PositionKind)!],def);
function template(scene:Scene,def:VehicleDefinition,level:number,model:number):ActorTemplate{
 const key=`${def.id}:${level<2?0:1}:${model}`,known=templates.get(key);if(known)return known;
 const road=isRoadVehicle(def),rig=road?createRoadVehicleVisual(scene,def,model,level):createCarVisual(scene,def,false,level),nodes:TransformNode[]=[];
 // Far road meshes address the same wheel indices as their detailed peers.
 for(const wheel of rig.wheels)nodes.push(wheel.steer,wheel.spin);
 if(def.bodyStyle==='motorcycle'||isRig(def.id))nodes.unshift(...rig.carriers??[]);
 else nodes.push(...rig.carriers??[]);
 const glass=rig.meshes.find(mesh=>mesh.material!.needAlphaBlending()),body=rig.meshes.find(mesh=>mesh.name==='sculpted-body'),solid=rig.meshes.filter(mesh=>mesh!==glass);
 let dark:PBRMaterial|null=null;const plain=road&&glass?createRoadVehicleVisual(scene,def,model,0):null;
 if(glass&&plain){
  const farGlass=new Mesh('far-glazing',scene);VertexData.ExtractFromMesh(glass,true,true).applyToMesh(farGlass);dark=new PBRMaterial('glass',scene);dark.albedoColor=Color3.FromHexString('#06090b');dark.metallic=0;dark.roughness=.07;farGlass.material=dark;farGlass.parent=rig.root;solid.push(farGlass,...plain.meshes);
 }
 const result:ActorTemplate={...gather(def.id,rig.root,solid,nodes,def.bodyStyle!=='motorcycle'&&(!road||level>=2),def,plain),
  wheelNodes:rig.wheels.map(wheel=>({steer:nodes.indexOf(wheel.steer)+1,spin:nodes.indexOf(wheel.spin)+1,front:wheel.front,...(wheel.as===undefined?{}:{as:wheel.as})})),
  glass:glass?VertexData.ExtractFromMesh(glass,true,true):null,torn:rig.torn??null,cracks:{}};
 if(body)result.frame=rig.frame??bodyFrame(def,body);
 // A crash can still need what no part of a simpler car wears: cracks are as pale as a number plate, and it is dark behind a torn bumper.
 if(glass)for(const [name,hex,roughness] of [['plate','#e4e6e1',.5],['dark-opening','#050607',.9]] as const)if(!result.columns.has(name)){
  const {r,g,b}=Color3.FromHexString(hex);if(result.finishes.length>=PALETTE_COLUMNS)throw new Error(`Too many finishes on ${def.id}`);
  result.columns.set(name,result.finishes.length);result.finishes.push({albedo:[r,g,b],metallic:0,roughness,glow:[0,0,0],coat:[0,0]});
 }
 rig.dispose();plain?.dispose();dark?.dispose();templates.set(key,result);return result;
}

/** A flying machine's parts as one shape: `nodes` are what turns by itself. Nothing on it bends. */
export type AircraftShape=Template;
export function gatherAircraft(id:string,root:TransformNode,meshes:readonly Mesh[],nodes:readonly TransformNode[]):AircraftShape{return gather(id,root,meshes,nodes,false,{bodyStyle:'motorcycle'} as VehicleDefinition);}

/** Builds the shapes of every ordinary vehicle ahead of time, one after another with a pause between, so that none is built on the frame it first appears in. */
export async function prepareActors(scene:Scene,defs:readonly VehicleDefinition[],level:number):Promise<void>{
 for(const def of [...defs,...RESPONSE_FLEET,...SERVICE_FLEET])for(let model=0;model<(def.bodyStyle==='motorcycle'||isRig(def.id)?1:roadModels(def).length);model++){if(scene.isDisposed)return;template(scene,def,level,model);await new Promise(done=>setTimeout(done,0));}
}

/** What a finish is made of, for a copy with one material: how it shines goes by it. */
export const COPY_MATT=0,COPY_METAL=85,COPY_GLOSS=170,COPY_PAINT=255;
const copyFinish=(name:string):number=>name==='paint'?COPY_PAINT:/^(glass|gloss-black|lamp-cover|headlight|led|signal|signal-left|brake-light|marker)$/.test(name)?COPY_GLOSS:/^(brushed-trim|wheel-alloy)$/.test(name)?COPY_METAL:COPY_MATT;
/**
 * An ordinary vehicle as it stands with nobody in it, in one piece, for many copies in one draw: its simpler shapes, or all but the
 * smallest parts. `tones` has the square root of each colour, and the finish.
 */
export function standingShape(scene:Scene,def:VehicleDefinition,level:number,model:number,full:boolean):{positions:Float32Array;normals:Float32Array;tones:Uint8Array;indices:Uint32Array}{
 const shape=template(scene,def,level,model),positions:number[]=[],normals:number[]=[],tones:number[]=[],indices:number[]=[],at=new Vector3(),pose=[Matrix.Identity(),...shape.nodes.map(node=>Matrix.Translation(node.position.x,node.position.y,node.position.z))],plain=!full&&shape.parts.some(part=>part.far===2);
 shape.nodes.forEach((node,i)=>{if(node.parent)pose[i+1]=pose[i+1]!.multiply(pose[node.parent]!);});
 const names=new Map([...shape.columns].map(([name,column])=>[column,name]));
 for(const part of shape.parts){
  if(part.stripe||part.crew||(plain?part.far!==2:part.far===2||part.size===3))continue;
  const first=positions.length/3,matrix=pose[part.node]!,[r,g,b]=shape.finishes[part.column]!.albedo,finish=copyFinish(names.get(part.column)!),byte=(v:number)=>Math.round(255*Math.sqrt(Math.min(1,Math.max(0,v))));
  for(let i=part.start*3;i<(part.start+part.count)*3;i+=3){
   Vector3.TransformCoordinatesFromFloatsToRef(shape.positions[i]!,shape.positions[i+1]!,shape.positions[i+2]!,matrix,at);positions.push(at.x,at.y,at.z);
   normals.push(shape.normals[i]!,shape.normals[i+1]!,shape.normals[i+2]!);tones.push(byte(r),byte(g),byte(b),finish);
  }
  for(const i of part.indices)indices.push(first+i-part.start);
 }
 return{positions:Float32Array.from(positions),normals:Float32Array.from(normals),tones:Uint8Array.from(tones),indices:Uint32Array.from(indices)};
}

/** Frames between two turns of the wheels at each detail level (0 beyond TRIM_PARTS_M, 2 near by). */
const WHEELS_EVERY:Readonly<Record<DetailLevel,number>>={0:4,1:2,2:1};
interface SkinOrder {indices:Indices;plain:number;far:number;ends:number[]}
/** One index list per shape for ordinary traffic. Each part keeps a view into
 * it for damage and distant copies. A stripe or a hidden driver changes only
 * the affected car's draw, leaving that shared list intact. */
function skinOrder(shape:Template,striped:boolean,crewed:boolean):SkinOrder{
 const standard=!striped&&crewed;
 if(standard&&shape.order)return shape.order;
 const included=(part:Part)=>part.far||(!part.stripe||striped)&&(!part.crew||crewed);
 let count=0;
 for(const part of shape.parts)if(included(part))count+=part.indices.length;
 const indices=shape.nodeOf.length<=65535?new Uint16Array(count):new Uint32Array(count);
 let at=0;
 const append=(part:Part)=>{
  const first=at;indices.set(part.indices,at);at+=part.indices.length;
  if(standard)part.indices=indices.subarray(first,at);
 };
 for(const part of shape.parts)if(part.far===2)append(part);
 const plain=at;
 for(const part of shape.parts)if(part.far===1)append(part);
 const far=at,ends=[at,at,at,at];
 for(const part of shape.parts)if(!part.far&&included(part)){append(part);ends[part.size]=at;}
 for(let i=1;i<4;i++)ends[i]=Math.max(ends[i]!,ends[i-1]!);
 const order={indices,plain,far,ends};
 if(standard)shape.order=order;
 return order;
}
/** All the solid parts of one car in one mesh: its wheels turn, steer and ride on their own, and what is too small to see is left out by the length of the draw. */
export class CarSkin implements FarSource{
 readonly mesh:Mesh;readonly row:number;
 /** Goes up when the bodywork changes shape or stripes. */
 version=0;
 private readonly palette:CarPalette;private readonly skeleton:Skeleton;private positions:Float32Array;private normals:Float32Array;
 /** Length of the draw at each detail level, and of the lamps alone. */private readonly lengths:[number,number,number]=[0,0,0];private lamps=0;/** Where the simpler shapes end, and the solid glass: what is drawn near by starts there. */private plain=0;private far=0;private level:DetailLevel=2;private onlyLamps=false;private striped=false;private crewed=true;private bent=false;
 constructor(scene:Scene,private readonly shape:Template,root:TransformNode,private readonly nodes:readonly TransformNode[],name:string){
  const palette=this.palette=CarPalette.of(scene),row=this.row=palette.take();shape.finishes.forEach((finish,column)=>palette.set(row,column,finish));
  const mesh=this.mesh=new Mesh(name,scene),uvs=new Float32Array(shape.positions.length/3*2);
  for(const part of shape.parts){const [u,v]=CarPalette.uv(row,part.column);for(let i=part.start;i<part.start+part.count;i++){uvs[i*2]=u;uvs[i*2+1]=v;}}
  const column=shape.columns.get('paint')??shape.columns.get('road-paint');
  if(column!==undefined)finishes.set(mesh,{u:CarPalette.uv(row,column)[0],speed:0,rain:0,time:0});
  this.positions=shape.positions;this.normals=shape.normals;
  mesh.setVerticesData(VertexBuffer.PositionKind,shape.positions,false);mesh.setVerticesData(VertexBuffer.NormalKind,shape.normals,false);mesh.setVerticesData(VertexBuffer.UVKind,uvs,false);
  // One node a vertex, all of its weight: a number each instead of four.
  mesh.setVerticesData(VertexBuffer.MatricesIndicesKind,shape.nodeOf,false,1);mesh.setVerticesData(VertexBuffer.MatricesWeightsKind,new Float32Array(shape.nodeOf.length).fill(1),false,1);mesh.numBoneInfluencers=1;
  const skeleton=this.skeleton=new Skeleton(name,name,scene),bones=[new Bone('car',skeleton,null,Matrix.Identity())];
  // Babylon stores previous skinned wheel transforms only for uniform palettes.
  if(trials.sharp==='a'&&scene.getEngine().isWebGPU&&!isMobileDevice()&&fitsVelocityPalette(nodes.length+1,scene.getEngine().getCaps().maxVertexUniformVectors))
   skeleton.useTextureToStoreBoneMatrices=false
  nodes.forEach((node,i)=>{const parent=shape.nodes[i]!.parent,bone=new Bone(node.name,skeleton,parent?bones[parent]!:null,Matrix.Identity());bone.linkTransformNode(node);bones.push(bone);});
  // Farther off the wheels are turned every second frame, then every fourth: they are a few points of light across there, and working them out took as long as the rest of the car.
  // Never before the first time: a car drawn without its matrices cost the whole picture in WebGPU.
  const prepare=skeleton.prepare.bind(skeleton);let skipped=0;
  skeleton.prepare=again=>{if(!again&&skeleton.getTransformMatrixTexture(mesh)&&++skipped<WHEELS_EVERY[this.level])return;skipped=0;prepare(again);};
  mesh.skeleton=skeleton;mesh.material=shape.coated?palette.coated:palette.plain;mesh.receiveShadows=true;mesh.isPickable=false;mesh.parent=root;
  this.order();
 }
 /** The wheels' vertices are kept round their own hubs, so the box comes from the whole car, with room for steered and bent wheels and its springs. Babylon measures again whenever the draw order or the positions are replaced. */
 private bound():void{const {min,max}=this.shape,room=this.nodes[0]?.name.startsWith("rig-section")?1.7:.25;this.mesh.setBoundingInfo(new BoundingInfo(min.subtractFromFloats(room,.2,.15),max.add(new Vector3(room,.2,.15))));}
 private order():void{
  const {indices,plain,far,ends}=skinOrder(this.shape,this.striped,this.crewed);
  this.plain=plain;this.far=far;
  this.mesh.setIndices(indices,null,true);this.lamps=ends[0]!;this.lengths.splice(0,3,ends[1]!,ends[2]!,ends[3]!);this.length();this.bound();
 }
 private length():void{const part=this.mesh.subMeshes[0]!,start=this.onlyLamps||this.level===2&&(this.glass||this.far===this.plain)?this.far:this.level===1?this.plain:0,end=this.onlyLamps?this.lamps:this.level===0&&this.plain?this.plain:this.lengths[this.level]!;part.indexStart=start;part.indexCount=end-start;this.mesh.isVisible=end>start;if(this.glass)this.glass.isVisible=!this.far||this.level===2;}
 /** See-through glass drawn beside this mesh. */glass:Mesh|null=null;
 /** Which stretch is drawn depends on the see-through glass being there. */refresh():void{this.length();}
 detail(level:DetailLevel):void{if(level===this.level)return;this.level=level;this.length();}
 lampsOnly(on:boolean):void{if(on===this.onlyLamps)return;this.onlyLamps=on;this.length();}
 /** Shows or hides the driver. */
 crew(on:boolean):void{if(on===this.crewed)return;this.crewed=on;this.order();}
 stripes(on:boolean):void{if(on===this.striped)return;this.striped=on;this.version++;this.order();}
 has(name:string):boolean{return this.shape.columns.has(name);}
 column(name:string):number{const column=this.shape.columns.get(name);if(column===undefined)throw new Error(`No finish ${name} on ${this.mesh.name}`);return column;}
 film(state:VehicleState){const s=finishes.get(this.mesh);if(s){s.film=state.film;s.speed=Math.abs(state.speedMps);}}
 rain(weather:CarWeather){const s=finishes.get(this.mesh);if(s){s.rain=weather.rain??0;s.time=weather.timeS*.04;}}
 colour(column:number,hex:string):void{const c=Color3.FromHexString(hex);this.palette.colour(this.row,column,c.r,c.g,c.b);}
 surface(column:number,metallic:number,roughness:number):void{this.palette.surface(this.row,column,metallic,roughness);}
 coat(column:number,strength:number,roughness:number):void{this.palette.coat(this.row,column,strength,roughness);}
 /** The finish a material has now, for a car whose materials are still changed by themselves. */
 copy(column:number,material:PBRMaterial):void{this.palette.set(this.row,column,finishOf(material));}
 glow(column:number,r:number,g:number,b:number):void{this.palette.glow(this.row,column,r,g,b);}
 /** Bends the bodywork, and everything fixed to it, to the damage. */
 bend(zones:ReturnType<typeof damageZones>):void{
  const {shape}=this,frame=shape.frame;if(!frame)return;
  // A sound body keeps the normals it was drawn with; only bent panels need new ones.
  const sound=zones.body+zones.front+zones.rear+zones.left+zones.right===0;if(sound&&!this.bent)return;
  this.loosen();const out:number[]=[];
  for(const part of shape.parts){
   if(!part.bends)continue;
   const from=part.start*3,to=from+part.count*3,base=shape.positions.subarray(from,to);
   if(part.bends==='mirror'){const o=part.origin,p=mirrorGone(zones,o.x)?tucked(frame,o.x,o.z):null;for(let i=0;i<base.length;i+=3)for(let k=0;k<3;k++)this.positions[from+i+k]=base[i+k]!+(p?p[k]!-(k===0?o.x:k===1?o.y:o.z):0);continue;}
   if(part.bends==='whole'){const o=part.origin,p=deformBody([o.x,o.y,o.z],out,frame,zones);for(let i=0;i<base.length;i+=3)for(let k=0;k<3;k++)this.positions[from+i+k]=base[i+k]!+p[k]!-(k===0?o.x:k===1?o.y:o.z);continue;}
   deformBody(base,out,frame,zones);if(part.bends==='vertices')raiseParts(out,shape.normals.subarray(from,to),base,frame,zones);this.positions.set(out,from);
   if(part.bends==='skin'&&sound)this.normals.set(shape.normals.subarray(from,to),from);else if(part.bends==='skin'){const normals:number[]=[];VertexData.ComputeNormals(out,part.indices.map(i=>i-part.start),normals);this.normals.set(normals,from);}
  }
  this.reshaped();
 }
 /** A whole car draws from the shapes its kind shares; a damaged one gets its own. */
 private loosen():void{if(this.bent)return;this.bent=true;this.positions=this.shape.positions.slice();this.normals=this.shape.normals.slice();this.mesh.setVerticesData(VertexBuffer.PositionKind,this.positions,true);this.mesh.setVerticesData(VertexBuffer.NormalKind,this.normals,true);this.bound();}
 private reshaped():void{this.mesh.updateVerticesData(VertexBuffer.PositionKind,this.positions,false);this.mesh.updateVerticesData(VertexBuffer.NormalKind,this.normals,false);this.version++;}
 /** Every part but the lamps as the wheels stand now, in the car's own frame, for the one-mesh car drawn far away. */
 appendFar(positions:number[],normals:number[],colors:number[],indices:number[]):void{
  const {shape,palette}=this,at=new Vector3(),pose=[Matrix.Identity(),...this.nodes.map(node=>Matrix.Compose(node.scaling,node.rotationQuaternion??Quaternion.FromEulerVector(node.rotation),node.position))];
  shape.nodes.forEach((node,i)=>{if(node.parent)pose[i+1]=pose[i+1]!.multiply(pose[node.parent]!);});
  for(const part of shape.parts){
   if(part.size===0||part.far||part.stripe&&!this.striped)continue;
   const first=positions.length/3,matrix=pose[part.node]!,[r,g,b]=palette.colourOf(this.row,part.column);
   for(let i=part.start*3;i<(part.start+part.count)*3;i+=3){
    Vector3.TransformCoordinatesFromFloatsToRef(this.positions[i]!,this.positions[i+1]!,this.positions[i+2]!,matrix,at);positions.push(at.x,at.y,at.z);
    Vector3.TransformNormalFromFloatsToRef(this.normals[i]!,this.normals[i+1]!,this.normals[i+2]!,matrix,at);normals.push(at.x,at.y,at.z);colors.push(r,g,b,1);
   }
   for(const i of part.indices)indices.push(first+i-part.start);
  }
 }
 /** Gives another mesh of this car (a torn bumper) one of its finishes. */
 dress(mesh:Mesh,column:number):void{const [u,v]=CarPalette.uv(this.row,column),uvs=new Float32Array(mesh.getTotalVertices()*2);for(let i=0;i<uvs.length;i+=2){uvs[i]=u;uvs[i+1]=v;}mesh.setVerticesData(VertexBuffer.UVKind,uvs,false);mesh.material=this.mesh.material;}
 dispose():void{this.mesh.dispose();this.skeleton.dispose();this.palette.giveBack(this.row);}
}

/**
 * Every car but the player's, with the same shapes, finishes and movements as createCarVisual (without its cockpit) and
 * createRoadVehicleVisual, in one mesh for the solid parts and one for the glass, instead of about 26 of each car's own.
 */
/** Instance-local column assignments leave the shared buffers and the next
 * driver's paint intact, including when a distant copy is built. */
function rivalSkin(shape:ActorTemplate,id:string):ActorTemplate{
 const pattern=RIVAL_MARKS.get(id),stripe=shape.columns.get('piping');
 if(!pattern||stripe===undefined)return shape;
 return {...shape,parts:shape.parts.map(part=>{
  if(!part.name.startsWith('helmet-panel-'))return part;
  const bit=Number(part.name.slice('helmet-panel-'.length));
  return pattern&bit?{...part,column:stripe}:part;
 })};
}
export function createActorVisual(scene:Scene,def:VehicleDefinition,level=5,model=0,id=''):ActorVisual{
 const shape=rivalSkin(template(scene,def,level,isRoadVehicle(def)?model:0),id),root=new TransformNode(def.id+'-rig',scene),nodes:TransformNode[]=[];
 for(const node of shape.nodes){const made=new TransformNode(node.name,scene);made.parent=node.parent?nodes[node.parent-1]!:root;made.position.copyFrom(node.position);nodes.push(made);}
 const gear=nodes.filter(n=>/^(exit-door|rescue-door|tilting-bed|wheel-yoke)$/.test(n.name));
 const poseDriver=bindDriver(nodes);
 const coupled=isRig(def.id);
 const wheels=shape.wheelNodes.map(({steer,spin,front,as})=>({steer:nodes[steer-1]!,spin:nodes[spin-1]!,front,...(as===undefined?{}:{as})}));
 const skin=new CarSkin(scene,shape,root,nodes,def.id+'-skin'),meshes=[skin.mesh];
 // At Medium the glass of ordinary vehicles is dark and solid: a second draw for each of them is for the levels above.
 if(shape.glass&&(level>2||!isRoadVehicle(def))){const glass=new Mesh('swept-glazing',scene);shape.glass.applyToMesh(glass);glass.material=CarPalette.of(scene).glass;const film=finishes.get(skin.mesh);if(film)finishes.set(glass,film);glass.parent=root;glass.receiveShadows=true;glass.isPickable=false;keepGlassDepthPass(glass);meshes.push(glass);if(isRoadVehicle(def)){skin.glass=glass;skin.refresh();}}
 let paint='',wheelColour='',metallic=-1,brakes:boolean|null=null,wetness=0,crumple='';
 const road=isRoadVehicle(def),rider=def.bodyStyle==='motorcycle',painted=skin.column(rider?'road-paint':'paint'),lamps=skin.column(rider?'road-tail-lights':'brake-light'),alloy=road?-1:skin.column('wheel-alloy');
 const bumpers:LooseBumper[]=[];
 const detached=Array.from({length:6},()=>new Quaternion()),local=new Quaternion(),inv=new Quaternion(),delta=new Vector3();
 const panels:Mesh[]=[];
 const spindles=wheels.map(w=>w.steer.position.clone());
 let loose=false;
 function restore(){
  if(!loose)return;
  for(let i=0;i<wheels.length;i++){
   const node=wheels[i].steer;
   node.position.copyFrom(spindles[i]);node.rotationQuaternion=null;
  }
  for(const panel of panels)panel.setEnabled(false);
  for(const b of bumpers)b.pivot.rotationQuaternion=null;
  loose=false;
 }
 function fragments(s:VehicleState){
  const a=s.damage.loose;if(!a)return;
  loose=true;
  const r=s.rotation,p=s.position;
  if(r)inv.set(-r.x,-r.y,-r.z,r.w);
  else Quaternion.RotationYawPitchRollToRef(-s.heading,0,0,inv);
  let used=0;
  const pose=(node:TransformNode,i:number)=>{
   const k=i*7;
   if(Math.hypot(a[k+3],a[k+4],a[k+5],a[k+6])<.5||used&(1<<i))return false;
   used|=1<<i;
   delta.set(a[k]-p.x,a[k+1]-p.y,a[k+2]-p.z);
   delta.rotateByQuaternionToRef(inv,node.position);
   local.set(a[k+3],a[k+4],a[k+5],a[k+6]);
   inv.multiplyToRef(local,detached[i]);
   const parent=node.parent as TransformNode;
   if(parent&&parent!==root){
    const t=parent.rotation;
    if(parent.rotationQuaternion)parent.rotationQuaternion.conjugateToRef(local);
    else {Quaternion.RotationYawPitchRollToRef(t.y,t.x,t.z,local);local.conjugateInPlace();}
    node.position.subtractToRef(parent.position,delta);delta.rotateByQuaternionToRef(local,node.position);
    local.multiplyToRef(detached[i],detached[i]);
   }
   node.rotationQuaternion=detached[i];return true;
  };
  for(const w of wheels)if(pose(w.steer,(w.front?0:2)+(rider||w.steer.position.x<=0?0:1)))w.spin.rotation.x=0;
  if(rider)return;
  for(let i=0;i<2;i++){
   if(bumpers[i]){pose(bumpers[i].pivot,4+i);continue;}
   if(shape.torn)continue;
   if(!panels[i]){
    const m=CreateBox('loose-guard',{width:def.widthM*.92,height:.24,depth:.21},scene);
    skin.dress(m,painted);m.parent=root;m.isPickable=false;meshes.push(m);panels[i]=m;
   }
   panels[i].setEnabled(pose(panels[i],4+i));
  }
 }
 /** Only a badly hit car has one hanging off. */
 const tearBumpers=()=>{if(bumpers.length||!shape.torn)return;for(const end of ['front','rear'] as const)bumpers.push(new LooseBumper(scene,root,end,shape.torn[end],(mesh,part)=>{skin.dress(mesh,part==='bumper'?painted:skin.column('dark-opening'));meshes.push(mesh);}));};
 /** Cracks in the screen at an end that was hit hard, gone again once it is repaired. */
 const crack=(end:'front'|'rear',shown:boolean)=>{
  const name=`cracked-${end}-screen`,made=meshes.find(mesh=>mesh.name===name);if(!shape.glass||made||!shown){made?.setEnabled(shown);return;}
  let data=shape.cracks[end];if(data===undefined){const lines=crackLines({positions:shape.glass.positions!,indices:shape.glass.indices!},end,def.id.length*7919+def.id.charCodeAt(0));data=null;if(lines){data=new VertexData();data.positions=lines.positions;data.indices=lines.indices;const normals:number[]=[];VertexData.ComputeNormals(lines.positions,lines.indices,normals);data.normals=normals;}shape.cracks[end]=data;}
  if(!data)return;const mesh=new Mesh(name,scene);data.applyToMesh(mesh);skin.dress(mesh,skin.column('plate'));mesh.parent=root;mesh.isPickable=false;meshes.push(mesh);
 };
 /** Streaks of bare metal on a side that something rubbed along. */
 const scratch=(side:-1|1,zones:ReturnType<typeof damageZones>)=>{
  const name=`cracked-${side<0?'left':'right'}-paint`,made=meshes.find(mesh=>mesh.name===name),part=shape.parts.find(p=>p.name==='sculpted-body');
  const data=zones.dents&&shape.frame&&part?(shape.scratches??=new Scratches(shape.positions.subarray(part.start*3,(part.start+part.count)*3),Array.from(part.indices,i=>i-part.start),shape.frame,def.id.length*104729+def.id.charCodeAt(1))).on(side,zones):null;
  if(!data){made?.setEnabled(false);return;}if(made){made.setEnabled(true);setShape(made,data);return;}
  const mesh=new Mesh(name,scene);setShape(mesh,data);skin.dress(mesh,skin.column('plate'));mesh.parent=root;mesh.isPickable=false;meshes.push(mesh);
 };
 let worn=0,front=0,rear=0,beam=0,tail=1;
 const shine=()=>{skin.surface(painted,Math.max(0,metallic),paintRoughness(metallic,wetness)+.30*worn);skin.coat(painted,.95-.62*worn,paintCoatRoughness(wetness)+.25*worn);};if(road)metallic=ROAD_PAINT_METAL;
 const tailLamps=()=>{const [r,g,b]=(rider?RIDER_LAMPS:CAR_LAMPS)[brakes?1:0]!,left=lampsLeft(rear)*tail;skin.glow(lamps,r*left,g*left,b*left);},headLamps=()=>{const left=lampsLeft(front);skin.glow(skin.column('headlight'),...headlampGlow(beam,left));if(skin.has('led'))skin.glow(skin.column('led'),...daylightGlow(road?ROAD_DAYLIGHT*left:left));};
 const showTail=(share=1)=>{if(Math.abs(share-tail)<=tail*.05)return;tail=share;tailLamps();};
 return{root,meshes,wheels,skin,
  update(state:VehicleState,brake=false,reducedMotion=false){
   poseDriver?.(-state.steeringAngleRad*10.5,-state.accelerationMps2,reducedMotion);
   if(road)skin.crew(!state.outside);
   if(gear.length)poseEquipment(gear,state,def);
   skin.film(state);const c=state.cosmetics;
   if(c.paint!==paint){paint=c.paint;skin.colour(painted,paint);if(!road){skin.colour(skin.column('helmet'),paint);skin.colour(skin.column('suit'),paint);skin.colour(skin.column('piping'),'#152234');}}
   if(brake!==brakes){brakes=brake;tailLamps();}
   restore();
   if(rider){poseMotorcycle(def,nodes[0]!,wheels,state);fragments(state);return;}
   if(coupled)poseRig(def,nodes,state.steeringAngleRad,state.hitches,state.trailerPoses);
   poseWheels(def,wheels,state);
   if(coupled)springWheels(def,nodes,wheels,state.trailerPoses);
   if(!road){
    if(c.wheelColor!==wheelColour){wheelColour=c.wheelColor;skin.colour(alloy,wheelColour);}
    if(c.metallic!==metallic){metallic=c.metallic;shine();}
    skin.stripes(c.stripe);
   }
   const zones=damageZones(state.damage),key=damageKey(zones);
   if(key===crumple||crumple===''&&key==='0:0:0:0:0'){fragments(state);return;}crumple=key;skin.bend(zones);
   worn=scuffed(zones);front=zones.front;rear=zones.rear;shine();tailLamps();headLamps();crack('front',front>CRACKS_FROM);crack('rear',rear>CRACKS_FROM);scratch(-1,zones);scratch(1,zones);
   if(looseBumper(zones.front)>0||looseBumper(zones.rear)>0)tearBumpers();
   for(const bumper of bumpers)bumper.pose(zones,shape.frame!);
   fragments(state);
  },
  ...(rider?{setLights(lights:CarLights){showTail(lights.tail);if(def.id==='traffic-bike'){skin.glow(skin.column('signal-left'),...signalGlow(lights.left));skin.glow(skin.column('signal'),...signalGlow(lights.right));}skin.glow(skin.column('headlight'),...headlampGlow(.55+.45*lights.beam));}}:{setWeather(weather:CarWeather){skin.rain(weather);const wet=Math.min(1,Math.max(0,weather.wetness));if(wet===wetness)return;wetness=wet;shine();},
   setLights(lights:CarLights){
    beam=lights.beam;headLamps();showTail(lights.tail);
    if(road){skin.glow(skin.column('signal-left'),...signalGlow(lights.left));skin.glow(skin.column('signal'),...signalGlow(lights.right));if(skin.has('marker'))skin.glow(skin.column('marker'),...markerGlow(lights.beam>.5));}
    else skin.glow(skin.column('signal'),...signalGlow(lights.left||lights.right));
   }}),
  ...(def.emergencyRole==='police'||def.id.startsWith('aid-')?{setEmergency(active:boolean,timeS:number,reducedMotion:boolean){const {blue,red}=emergencyGlow(active,timeS,reducedMotion);skin.glow(skin.column('waypoint-blue'),...blue);skin.glow(skin.column('waypoint-red'),...red);}}:{}),
  dispose(){skin.dispose();root.dispose(false);},
 };
}
const CAR_LAMPS=[RUNNING_GLOW,BRAKE_GLOW] as const,RIDER_LAMPS=[[.65,.018,.008],[2,.018,.008]] as const;

/** Parts that stay as they are: see-through, reflecting or lit by a picture of their own, or only there when the filler is open. */
const APART=/^(driver-cushion|swept-glazing|side-mirror-surface|rear-view-mirror|live-display|energy-service-(opening|collar|cover))$/;
/** The player's own car, with its cockpit: createCarVisual with its solid parts in two meshes, one under clear coat and one not, in place of about thirty. */
export function createPlayerVisual(scene:Scene,def:VehicleDefinition,level=5):CarVisual{
 const rig=createCarVisual(scene,def,true,level),solid=rig.meshes.filter(mesh=>!APART.test(mesh.name));
 /** What these parts move with, each after what carries it. */
 const carriers=(meshes:readonly Mesh[])=>{const nodes:TransformNode[]=[],follow=(node:TransformNode)=>{if(node===rig.root||nodes.includes(node))return;follow(node.parent as TransformNode);nodes.push(node);};for(const mesh of meshes)follow(mesh.parent as TransformNode);return nodes;};
 const frame=bodyFrame(def,solid.find(mesh=>mesh.name==='sculpted-body')!),coated=(mesh:Mesh)=>(mesh.material as PBRMaterial).clearCoat.isEnabled;
 const skins=[true,false].map(coat=>{const parts=solid.filter(mesh=>coated(mesh)===coat),nodes=carriers(parts),shape=gather(def.id,rig.root,parts,nodes,coat,def);shape.frame=frame;return new CarSkin(scene,shape,rig.root,nodes,`${def.id}-${coat?'painted':'fitted'}-skin`);}) as [CarSkin,CarSkin];
 // The lights, paint and wheels keep the materials that rig.update changes, and their finishes are copied from there.
 const kept=new Map<string,PBRMaterial>();for(const mesh of solid)kept.set(plainName(mesh.material!.name),mesh.material as PBRMaterial);
 const [painted,fitted]=skins,follows=([[painted,'paint'],[fitted,'wheel-alloy'],[fitted,'brake-light'],[fitted,'headlight'],[fitted,'signal'],[fitted,'led']] as const).map(([skin,name])=>({skin,column:skin.column(name),material:kept.get(name)!}));
 const film=finishes.get(painted.mesh);
 if(film)for(const mesh of rig.meshes)if(mesh.name==='swept-glazing')finishes.set(mesh,film);
 const copy=()=>{for(const {skin,column,material} of follows)skin.copy(column,material);};
 rig.handOverBody!(zones=>{for(const skin of skins)skin.bend(zones);});
 for(const mesh of solid)mesh.dispose();
 // The simple levels leave out what only a driver looks at.
 const indoors=rig.meshes.filter(mesh=>mesh.name==='rear-view-mirror'||mesh.name==='live-display');
 const meshes=[...skins.map(skin=>skin.mesh),...rig.meshes.filter(mesh=>!solid.includes(mesh))];copy();
 return{...rig,meshes,update(state,brake,reducedMotion){painted.film(state);rig.update(state,brake,reducedMotion);fitted.stripes(state.cosmetics.stripe);copy();for(const mesh of rig.meshes)if(/^(cracked|torn)-/.test(mesh.name)&&!meshes.includes(mesh))meshes.push(mesh);},setWeather(weather){painted.rain(weather);rig.setWeather!(weather);copy();},setLights(lights){rig.setLights!(lights);copy();},setInside(inside){rig.setInside!(inside);for(const skin of skins)skin.crew(!inside);if(level<2)for(const mesh of indoors)mesh.isVisible=inside;},dispose(){for(const skin of skins)skin.dispose();rig.dispose();}};
}
