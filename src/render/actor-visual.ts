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
import {BRAKE_GLOW,createCarVisual,paintRoughness,paintCoatRoughness,poseWheels,RUNNING_GLOW,type CarVisual,type CarWeather} from './car';
import {CarPalette,PALETTE_COLUMNS,type Finish} from './car-palette';
import {damageZones,deformBody,looseBumper,looseBumperPose,type BodyFrame} from './damage-shape';
import type {FarSource} from './distant-car';
import {keepGlassDepthPass} from './glass-prepass';
import {emergencyGlow} from './emergency-glow';
import {poseMotorcycle} from './police-motorcycle';
import {createRoadVehicleVisual} from './road-vehicles';

/** A rival, a traffic car or a police car as drawn. */
export interface ActorVisual extends Pick<CarVisual,'root'|'meshes'|'wheels'|'update'|'setWeather'|'setEmergency'|'dispose'>{skin:CarSkin;}

/** What a run of vertices moves with: the car itself (0) or one of its nodes (1 and up). */
interface Node{name:string;parent:number;position:Vector3;}
interface Part{name:string;column:number;node:number;start:number;count:number;/** 0 lamps, 1 always drawn, 2 trim, 3 small. */size:0|1|2|3;indices:Uint32Array;
 /** Body stripes are drawn only on cars that have them. */stripe:boolean;
 /** Bends with the bodywork: vertex by vertex, or (when it has a place of its own) as a whole. */bends:'skin'|'vertices'|'whole'|null;origin:Vector3;}
interface Template{coated:boolean;nodes:Node[];parts:Part[];finishes:Finish[];columns:Map<string,number>;positions:Float32Array;normals:Float32Array;nodeOf:Float32Array;min:Vector3;max:Vector3;frame:BodyFrame|null;}
interface ActorTemplate extends Template{wheelNodes:{steer:number;spin:number;front:boolean}[];glass:VertexData|null;bumper:VertexData|null;}
/** Built once for each kind of car: making its surfaces takes tens of milliseconds, which used to fall on the frame a car appeared in. */
const templates=new Map<string,ActorTemplate>();
const isRoadVehicle=(def:VehicleDefinition)=>!!def.bodyStyle&&def.bodyStyle!=='hypercar';
/** Lamps are drawn at any distance: a police car's flashing lights have to be seen from far behind. */
const LAMPS=/^(brake-light|led|road-tail-lights|waypoint-(blue|red))$/,plainName=(name:string)=>name.replace(/-\d+$/,'');

function finishOf(material:PBRMaterial):Finish{
 const {albedoColor:a,emissiveColor:e,clearCoat:c}=material;
 return{albedo:[a.r,a.g,a.b],metallic:material.metallic??0,roughness:material.roughness??1,glow:[e.r,e.g,e.b],coat:c.isEnabled?[c.intensity,c.roughness]:[0,0]};
}
/** Gathers the parts of a car that was built separately: `nodes` are what they move with, each after its parent; anything else hangs on `root`. */
function gather(id:string,root:TransformNode,meshes:readonly Mesh[],nodes:readonly TransformNode[],coated:boolean,def:VehicleDefinition):Template{
 const result:Template={coated,nodes:nodes.map(node=>({name:node.name,parent:nodes.indexOf(node.parent as TransformNode)+1,position:node.position.clone()})),
  parts:[],finishes:[],columns:new Map(),positions:new Float32Array(0),normals:new Float32Array(0),nodeOf:new Float32Array(0),min:new Vector3(Infinity,Infinity,Infinity),max:new Vector3(-Infinity,-Infinity,-Infinity),frame:null};
 root.computeWorldMatrix(true);const toRoot=Matrix.Invert(root.getWorldMatrix()),positions:number[]=[],normals:number[]=[],nodeOf:number[]=[],at=new Vector3();
 for(const mesh of meshes){
  const material=mesh.material as PBRMaterial,name=plainName(material.name),p=mesh.getVerticesData(VertexBuffer.PositionKind)!,n=mesh.getVerticesData(VertexBuffer.NormalKind)!,order=mesh.getIndices()!;
  let column=result.columns.get(name);
  if(column===undefined){column=result.finishes.length;if(column>=PALETTE_COLUMNS)throw new Error(`Too many finishes on ${id}`);result.finishes.push(finishOf(material));result.columns.set(name,column);}
  const parent=mesh.parent as TransformNode,node=parent===root?0:nodes.indexOf(parent)+1;if(parent!==root&&!node)throw new Error(`Unexpected part ${mesh.name}`);
  const world=mesh.computeWorldMatrix(true).multiply(toRoot),own=mesh.getWorldMatrix().multiply(Matrix.Invert(parent.computeWorldMatrix(true))),start=positions.length/3,sides=material.backFaceCulling?1:2,turned=own.determinant()<0,facing=Matrix.Transpose(Matrix.Invert(own));
  for(let side=0;side<sides;side++)for(let i=0;i<p.length;i+=3){
   Vector3.TransformCoordinatesFromFloatsToRef(p[i]!,p[i+1]!,p[i+2]!,own,at);positions.push(at.x,at.y,at.z);
   Vector3.TransformCoordinatesFromFloatsToRef(p[i]!,p[i+1]!,p[i+2]!,world,at);result.min.minimizeInPlace(at);result.max.maximizeInPlace(at);
   // A squashed part's faces turn the other way from its shape.
   Vector3.TransformNormalFromFloatsToRef(n[i]!,n[i+1]!,n[i+2]!,facing,at);at.normalize();normals.push(at.x,at.y,at.z);nodeOf.push(node);
  }
  // A part seen from both sides has its faces twice, turned over, with the same normals: as it is lit without culling.
  const count=p.length/3,indices:number[]=[];
  for(let side=0;side<sides;side++)for(let i=0;i<order.length;i+=3){const flip=turned!==side>0,first=start+side*count;indices.push(first+order[i]!,first+order[i+(flip?2:1)]!,first+order[i+(flip?1:2)]!);}
  const size=partSize(mesh),stripe=name==='stripe',body=mesh.name==='sculpted-body',still=mesh.position.lengthSquared()===0&&!mesh.rotationQuaternion&&mesh.rotation.lengthSquared()===0&&mesh.scaling.equalsToFloats(1,1,1);
  result.parts.push({name:mesh.name,column,node,start,count:count*sides,size:LAMPS.test(name)?0:size==='large'?1:size==='trim'?2:3,indices:Uint32Array.from(indices),stripe,
   bends:isRoadVehicle(def)||node||stripe||mesh.name==='side-mirror-surface'?null:body?'skin':still?'vertices':'whole',origin:mesh.position.clone()});
 }
 result.parts.sort((a,b)=>a.size-b.size);
 result.positions=Float32Array.from(positions);result.normals=Float32Array.from(normals);result.nodeOf=Float32Array.from(nodeOf);return result;
}
function bodyFrame(def:VehicleDefinition,body:Mesh):BodyFrame{
 const p=body.getVerticesData(VertexBuffer.PositionKind)!,f:BodyFrame={lengthM:def.lengthM,widthM:def.widthM,minY:Infinity,maxY:-Infinity,minZ:Infinity,maxZ:-Infinity};
 for(let i=0;i<p.length;i+=3){f.minY=Math.min(f.minY,p[i+1]!);f.maxY=Math.max(f.maxY,p[i+1]!);f.minZ=Math.min(f.minZ,p[i+2]!);f.maxZ=Math.max(f.maxZ,p[i+2]!);}return f;
}
function template(scene:Scene,def:VehicleDefinition):ActorTemplate{
 const known=templates.get(def.id);if(known)return known;
 const road=isRoadVehicle(def),rig=road?createRoadVehicleVisual(scene,def):createCarVisual(scene,def,false),nodes:TransformNode[]=[...rig.carriers??[]];
 // Traffic's coachwork stands on the car's own axes; a crash squashes it (CarSkin.squash).
 for(const mesh of rig.meshes)if(mesh.parent!.name==='coachwork')mesh.parent=rig.root;
 for(const wheel of rig.wheels)nodes.push(wheel.steer,wheel.spin);
 const glass=rig.meshes.find(mesh=>mesh.material!.needAlphaBlending()),bumper=rig.meshes.find(mesh=>mesh.name.startsWith('torn-')),body=rig.meshes.find(mesh=>mesh.name==='sculpted-body');
 const result:ActorTemplate={...gather(def.id,rig.root,rig.meshes.filter(mesh=>mesh!==glass&&!mesh.name.startsWith('torn-')),nodes,!road,def),
  wheelNodes:rig.wheels.map(wheel=>({steer:nodes.indexOf(wheel.steer)+1,spin:nodes.indexOf(wheel.spin)+1,front:wheel.front})),
  glass:glass?VertexData.ExtractFromMesh(glass,true,true):null,bumper:bumper?VertexData.ExtractFromMesh(bumper,true,true):null};
 if(body)result.frame=bodyFrame(def,body);
 rig.dispose();templates.set(def.id,result);return result;
}

/** All the solid parts of one car in one mesh: its wheels turn, steer and ride on their own, and what is too small to see is left out by the length of the draw. */
export class CarSkin implements FarSource{
 readonly mesh:Mesh;readonly row:number;
 /** Goes up when the bodywork changes shape or stripes. */
 version=0;
 private readonly palette:CarPalette;private readonly skeleton:Skeleton;private positions:Float32Array;private normals:Float32Array;
 /** Length of the draw at each detail level, and of the lamps alone. */private readonly lengths:[number,number,number]=[0,0,0];private lamps=0;private level:DetailLevel=2;private onlyLamps=false;private striped=false;private bent=false;
 constructor(scene:Scene,private readonly shape:Template,root:TransformNode,private readonly nodes:readonly TransformNode[],name:string){
  const palette=this.palette=CarPalette.of(scene),row=this.row=palette.take();shape.finishes.forEach((finish,column)=>palette.set(row,column,finish));
  const mesh=this.mesh=new Mesh(name,scene),uvs=new Float32Array(shape.positions.length/3*2);
  for(const part of shape.parts){const [u,v]=CarPalette.uv(row,part.column);for(let i=part.start;i<part.start+part.count;i++){uvs[i*2]=u;uvs[i*2+1]=v;}}
  this.positions=shape.positions;this.normals=shape.normals;
  mesh.setVerticesData(VertexBuffer.PositionKind,shape.positions,false);mesh.setVerticesData(VertexBuffer.NormalKind,shape.normals,false);mesh.setVerticesData(VertexBuffer.UVKind,uvs,false);
  // One node a vertex, all of its weight: a number each instead of four.
  mesh.setVerticesData(VertexBuffer.MatricesIndicesKind,shape.nodeOf,false,1);mesh.setVerticesData(VertexBuffer.MatricesWeightsKind,new Float32Array(shape.nodeOf.length).fill(1),false,1);mesh.numBoneInfluencers=1;
  const skeleton=this.skeleton=new Skeleton(name,name,scene),bones=[new Bone('car',skeleton,null,Matrix.Identity())];
  nodes.forEach((node,i)=>{const parent=shape.nodes[i]!.parent,bone=new Bone(node.name,skeleton,parent?bones[parent]!:null,Matrix.Identity());bone.linkTransformNode(node);bones.push(bone);});
  mesh.skeleton=skeleton;mesh.material=shape.coated?palette.coated:palette.plain;mesh.receiveShadows=true;mesh.isPickable=false;mesh.parent=root;
  this.order();
 }
 /** The wheels' vertices are kept round their own hubs, so the box comes from the whole car, with room for steered and bent wheels and its springs. Babylon measures again whenever the draw order or the positions are replaced. */
 private bound():void{const {min,max}=this.shape;this.mesh.setBoundingInfo(new BoundingInfo(min.subtractFromFloats(.25,.2,.15),max.add(new Vector3(.25,.2,.15))));}
 private order():void{
  const indices:number[]=[],ends=[0,0,0,0];
  for(const part of this.shape.parts){if(part.stripe&&!this.striped)continue;for(const i of part.indices)indices.push(i);ends[part.size]=indices.length;}
  for(let i=1;i<4;i++)ends[i]=Math.max(ends[i]!,ends[i-1]!);
  this.mesh.setIndices(indices,null,true);this.lamps=ends[0]!;this.lengths.splice(0,3,ends[1]!,ends[2]!,ends[3]!);this.length();this.bound();
 }
 private length():void{const part=this.mesh.subMeshes[0]!;part.indexCount=this.onlyLamps?this.lamps:this.lengths[this.level]!;this.mesh.isVisible=part.indexCount>0;}
 detail(level:DetailLevel):void{if(level===this.level)return;this.level=level;this.length();}
 lampsOnly(on:boolean):void{if(on===this.onlyLamps)return;this.onlyLamps=on;this.length();}
 stripes(on:boolean):void{if(on===this.striped)return;this.striped=on;this.version++;this.order();}
 column(name:string):number{const column=this.shape.columns.get(name);if(column===undefined)throw new Error(`No finish ${name} on ${this.mesh.name}`);return column;}
 colour(column:number,hex:string):void{const c=Color3.FromHexString(hex);this.palette.colour(this.row,column,c.r,c.g,c.b);}
 surface(column:number,metallic:number,roughness:number):void{this.palette.surface(this.row,column,metallic,roughness);}
 coat(column:number,strength:number,roughness:number):void{this.palette.coat(this.row,column,strength,roughness);}
 /** The finish a material has now, for a car whose materials are still changed by themselves. */
 copy(column:number,material:PBRMaterial):void{this.palette.set(this.row,column,finishOf(material));}
 glow(column:number,r:number,g:number,b:number):void{this.palette.glow(this.row,column,r,g,b);}
 /** Bends the bodywork, and everything fixed to it, to the damage. */
 bend(zones:ReturnType<typeof damageZones>):void{
  const {shape}=this,frame=shape.frame;if(!frame)return;
  this.loosen();const out:number[]=[];
  for(const part of shape.parts){
   if(!part.bends)continue;
   const from=part.start*3,to=from+part.count*3,base=shape.positions.subarray(from,to);
   if(part.bends==='whole'){const o=part.origin,p=deformBody([o.x,o.y,o.z],out,frame,zones);for(let i=0;i<base.length;i+=3)for(let k=0;k<3;k++)this.positions[from+i+k]=base[i+k]!+p[k]!-(k===0?o.x:k===1?o.y:o.z);continue;}
   this.positions.set(deformBody(base,out,frame,zones),from);
   if(part.bends==='skin'){const normals:number[]=[];VertexData.ComputeNormals(out,part.indices.map(i=>i-part.start),normals);this.normals.set(normals,from);}
  }
  this.reshaped();
 }
 /** Presses everything but the wheels down to a share of its height. */
 squash(height:number):void{
  const {positions:p,normals:n,nodeOf}=this.shape;this.loosen();
  for(let i=0;i<nodeOf.length;i++){if(nodeOf[i])continue;const at=i*3,x=n[at]!,y=n[at+1]!/height,z=n[at+2]!,length=Math.hypot(x,y,z)||1;this.positions[at+1]=p[at+1]!*height;this.normals[at]=x/length;this.normals[at+1]=y/length;this.normals[at+2]=z/length;}
  this.reshaped();
 }
 /** A whole car draws from the shapes its kind shares; a damaged one gets its own. */
 private loosen():void{if(this.bent)return;this.bent=true;this.positions=this.shape.positions.slice();this.normals=this.shape.normals.slice();this.mesh.setVerticesData(VertexBuffer.PositionKind,this.positions,true);this.mesh.setVerticesData(VertexBuffer.NormalKind,this.normals,true);this.bound();}
 private reshaped():void{this.mesh.updateVerticesData(VertexBuffer.PositionKind,this.positions,false);this.mesh.updateVerticesData(VertexBuffer.NormalKind,this.normals,false);this.version++;}
 /** Every part but the lamps as the wheels stand now, in the car's own frame, for the one-mesh car drawn far away. */
 appendFar(positions:number[],normals:number[],colors:number[],indices:number[]):void{
  const {shape,palette}=this,at=new Vector3(),pose=[Matrix.Identity(),...this.nodes.map(node=>Matrix.Compose(node.scaling,Quaternion.FromEulerVector(node.rotation),node.position))];
  shape.nodes.forEach((node,i)=>{if(node.parent)pose[i+1]=pose[i+1]!.multiply(pose[node.parent]!);});
  for(const part of shape.parts){
   if(part.size===0||part.stripe&&!this.striped)continue;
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
export function createActorVisual(scene:Scene,def:VehicleDefinition):ActorVisual{
 const shape=template(scene,def),root=new TransformNode(def.id+'-rig',scene),nodes:TransformNode[]=[];
 for(const node of shape.nodes){const made=new TransformNode(node.name,scene);made.parent=node.parent?nodes[node.parent-1]!:root;made.position.copyFrom(node.position);nodes.push(made);}
 const wheels=shape.wheelNodes.map(({steer,spin,front})=>({steer:nodes[steer-1]!,spin:nodes[spin-1]!,front}));
 const skin=new CarSkin(scene,shape,root,nodes,def.id+'-skin'),meshes=[skin.mesh];
 if(shape.glass){const glass=new Mesh('swept-glazing',scene);shape.glass.applyToMesh(glass);glass.material=CarPalette.of(scene).glass;glass.parent=root;glass.receiveShadows=true;glass.isPickable=false;keepGlassDepthPass(glass);meshes.push(glass);}
 let paint='',wheelColour='',metallic=-1,brakes:boolean|null=null,wetness=0,crumple='',squashed=1;
 const road=isRoadVehicle(def),painted=skin.column(road?'road-paint':'paint'),lamps=skin.column(road?'road-tail-lights':'brake-light'),alloy=road?-1:skin.column('wheel-alloy');
 const bumpers:{sign:1|-1;pivot:TransformNode}[]=[];
 /** Only a badly hit car has one hanging off. */
 const tearBumpers=()=>{if(bumpers.length||!shape.bumper)return;for(const sign of [1,-1] as const){const pivot=new TransformNode(sign>0?'torn-front-bumper-hinge':'torn-rear-bumper-hinge',scene),piece=new Mesh(sign>0?'torn-front-bumper':'torn-rear-bumper',scene);pivot.parent=root;shape.bumper.applyToMesh(piece);skin.dress(piece,painted);piece.position.x=-def.widthM*.31;piece.parent=pivot;piece.receiveShadows=true;piece.isPickable=false;meshes.push(piece);bumpers.push({sign,pivot});}};
 const shine=()=>skin.surface(painted,Math.max(0,metallic),paintRoughness(metallic,wetness));
 return{root,meshes,wheels,skin,
  update(state:VehicleState,brake=false){
   const c=state.cosmetics;
   if(c.paint!==paint){paint=c.paint;skin.colour(painted,paint);}
   if(brake!==brakes){brakes=brake;const [r,g,b]=(road?ROAD_LAMPS:CAR_LAMPS)[brake?1:0]!;skin.glow(lamps,r,g,b);}
   if(def.bodyStyle==='motorcycle'){poseMotorcycle(def,nodes[0]!,wheels,state);return;}
   poseWheels(def,wheels,state,!road);
   if(road){const height=1-Math.round(state.damage.body*400)/400*.08;if(height!==squashed){squashed=height;skin.squash(height);}return;}
   if(c.wheelColor!==wheelColour){wheelColour=c.wheelColor;skin.colour(alloy,wheelColour);}
   if(c.metallic!==metallic){metallic=c.metallic;shine();}
   skin.stripes(c.stripe);
   const zones=damageZones(state.damage),key=[zones.body,zones.front,zones.rear,zones.left,zones.right].map(v=>Math.round(v*400)).join(':');
   if(key===crumple||crumple===''&&key==='0:0:0:0:0')return;crumple=key;skin.bend(zones);
   if(looseBumper(zones.front)>0||looseBumper(zones.rear)>0)tearBumpers();
   for(const {sign,pivot} of bumpers)looseBumperPose(pivot,sign,sign>0?zones.front:zones.rear,shape.frame!);
  },
  ...(road?{}:{setWeather(weather:CarWeather){const wet=Math.min(1,Math.max(0,weather.wetness));if(wet===wetness)return;wetness=wet;shine();skin.coat(painted,.95,paintCoatRoughness(wet));}}),
  ...(def.emergencyRole==='police'?{setEmergency(active:boolean,timeS:number,reducedMotion:boolean){const {blue,red}=emergencyGlow(active,timeS,reducedMotion);skin.glow(skin.column('waypoint-blue'),...blue);skin.glow(skin.column('waypoint-red'),...red);}}:{}),
  dispose(){skin.dispose();root.dispose(false);},
 };
}
const CAR_LAMPS=[RUNNING_GLOW,BRAKE_GLOW] as const,ROAD_LAMPS=[[.65,.018,.008],[2,.018,.008]] as const;

/** Parts that stay as they are: see-through, reflecting or lit by a picture of their own, or only there when the filler is open or a bumper hangs off. */
const APART=/^(swept-glazing|side-mirror-surface|rear-view-mirror|live-display|torn-(front|rear)-bumper|energy-service-(opening|collar|cover))$/;
/** The player's own car, with its cockpit: createCarVisual with its solid parts in two meshes, one under clear coat and one not, in place of about thirty. */
export function createPlayerVisual(scene:Scene,def:VehicleDefinition):CarVisual{
 const rig=createCarVisual(scene,def,true),solid=rig.meshes.filter(mesh=>!APART.test(mesh.name));
 /** What these parts move with, each after what carries it. */
 const carriers=(meshes:readonly Mesh[])=>{const nodes:TransformNode[]=[],follow=(node:TransformNode)=>{if(node===rig.root||nodes.includes(node))return;follow(node.parent as TransformNode);nodes.push(node);};for(const mesh of meshes)follow(mesh.parent as TransformNode);return nodes;};
 const frame=bodyFrame(def,solid.find(mesh=>mesh.name==='sculpted-body')!),coated=(mesh:Mesh)=>(mesh.material as PBRMaterial).clearCoat.isEnabled;
 const skins=[true,false].map(coat=>{const parts=solid.filter(mesh=>coated(mesh)===coat),nodes=carriers(parts),shape=gather(def.id,rig.root,parts,nodes,coat,def);shape.frame=frame;return new CarSkin(scene,shape,rig.root,nodes,`${def.id}-${coat?'painted':'fitted'}-skin`);}) as [CarSkin,CarSkin];
 // The lights, paint and wheels keep the materials that rig.update changes, and their finishes are copied from there.
 const kept=new Map<string,PBRMaterial>();for(const mesh of solid)kept.set(plainName(mesh.material!.name),mesh.material as PBRMaterial);
 const [painted,fitted]=skins,follows=([[painted,'paint'],[fitted,'wheel-alloy'],[fitted,'brake-light']] as const).map(([skin,name])=>({skin,column:skin.column(name),material:kept.get(name)!}));
 const copy=()=>{for(const {skin,column,material} of follows)skin.copy(column,material);};
 rig.handOverBody!(zones=>{for(const skin of skins)skin.bend(zones);});
 for(const mesh of solid)mesh.dispose();
 const meshes=[...skins.map(skin=>skin.mesh),...rig.meshes.filter(mesh=>!solid.includes(mesh))];copy();
 return{...rig,meshes,update(state,brake){rig.update(state,brake);fitted.stripes(state.cosmetics.stripe);copy();},setWeather(weather){rig.setWeather!(weather);copy();},dispose(){for(const skin of skins)skin.dispose();rig.dispose();}};
}
