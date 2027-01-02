/**
 * Trees on the hillsides beyond the planted ones: one upright card a tree that turns to the camera,
 * all the trees of a streamed tile in one draw. Where they stand is worked out from the same noise
 * and the same rule as the land under them (land-shader.ts `trees`), so a stand of trees and the
 * forest painted on the slope are the same forest and take the same light (a tree stands on the face its slope turns to the sun), and the tree line, cliffs, clearings and dry
 * southern slopes stay open. On the mountains past the streamed ground a card holds a row of trees. For the picture only: nothing here is solid.
 */
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Material} from '@babylonjs/core/Materials/material';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {BoundingInfo} from '@babylonjs/core/Culling/boundingInfo';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import type {Scene} from '@babylonjs/core/scene';
import {FOLIAGE_SPECIES,paintFoliageVariant} from './coastal-foliage';
import {HILL_TREE_SHEET as SHEET,HILL_CELL_PX as CELL_PX,HILL_ATLAS_COLUMNS as COLUMNS,mountainRowColumn,mountainRowLeafy,paintMountainRows} from './hill-forest-atlas';
import {LAND_COVER,LAND_NOISE_PX,LAND_PLACE,landLookUniforms,hillNoisePixels,LAND_LOOK_UNIFORMS,type LandState} from './land-shader';
import {sortedOffsets} from './look/blade-order';
import {TREE_LINE_M} from '../world/land-cover';

/** Trees stand from here outwards, metres from the pavement: the planted ones thin out just inside it. */
export const HILL_TREES_FROM_M=140;
/** Ground for one tree at full detail, square metres. */
const TREE_M2=120;
/** Far mountain cards hold rows from a separate atlas; hill cards still depict single trees. */
export interface ForestKind {/** Ground for one card at full detail, square metres. */readonly cardM2:number;/** Width of a row of trees, or 0 for single ones. */readonly group:number;/** Nearest to the pavement, metres. */readonly fromM:number;readonly layerMask?:number}
export const HILL_TREES:ForestKind={cardM2:TREE_M2,group:0,fromM:HILL_TREES_FROM_M},FAR_TREES:ForestKind={cardM2:1900,group:44,fromM:830};
/** Per vertex: metres to the side and up from the tree's foot, its shade, and leafy (1) or not. */
const CARD='hillCard';

/** The same for the rows of trees on the mountains beyond: from High on. */
export const farForestShare=(profile:Readonly<{trees:number;farView:number}>)=>profile.farView<=0||profile.trees<=600?0:profile.trees<=1000?.6:1;
/** Share of the hillside's trees a graphics level draws: none at Minimum, a tenth at Low, all from Ultra on. */
export const hillForestShare=(profile:Readonly<{trees:number;farView:number}>)=>profile.farView<=0?0:profile.trees<=300?.12:profile.trees<=600?.4:profile.trees<=1000?.75:1;

const smooth=(a:number,b:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
let pixels:Uint8Array|null=null;
/** A channel of the land's noise, 0..1, as the shader reads it (without its blending). */
function noise(x:number,y:number,period:number,channel:number):number{
 const p=pixels??=hillNoisePixels(),n=LAND_NOISE_PX,i=((Math.floor(x/period*n)%n)+n)%n,j=((Math.floor(y/period*n)%n)+n)%n;return p[(j*n+i)*4+channel]!/255;
}
/** The tide reaches this high; heights every 97 m put some of the shore lower than it stands. */
const SHORE_M=2.5;
export interface LandPoint {readonly x:number;readonly z:number;/** 1 less the vertical share of the normal. */readonly tilt:number;/** Southward share of the normal. */readonly sunny:number;/** landPlace and landCover (land-shader.ts). */readonly place:ArrayLike<number>;readonly cover:ArrayLike<number>;readonly at?:number}
/** Share of the ground under trees (0..1) and how leafy they are: the shader's rule, for one point. */
export function treesAt(p:LandPoint):{trees:number;leafy:number}{
 const o=(p.at??0)*4,sea=p.place[o]!,dry=p.place[o+1]!,wet=p.place[o+2]!,rockies=p.place[o+3]!,coast=Math.max(0,1-dry-wet-rockies),{x,z}=p,by=(a:number,b:number,c:number,d:number)=>coast*a+dry*b+wet*c+rockies*d;
 const broadX=noise(x,z,4096,0),broadY=noise(x,z,4096,1),standX=noise(z,x,1024,0),standY=noise(z,x,1024,1),clumpX=noise(x,z,512,0),clumpY=noise(x,z,512,1),crownX=noise(z,x,128,0);
 const treeLine=by(TREE_LINE_M.coast,TREE_LINE_M.dry,TREE_LINE_M.wet,TREE_LINE_M.rockies)+(broadX-.5)*260;
 const thin=1-smooth(treeLine-230,treeLine+90,sea+(standY-.5)*280+(clumpX-.5)*170+(crownX-.5)*60-p.sunny*70),floorTop=by(70,400,450,1200);
 const wild=Math.min(1,Math.max(smooth(.012,.05,p.tilt),smooth(floorTop,floorTop+150,sea))+smooth(.42,.6,broadY*.5+standX*.5));
 const shade=smooth(.36,.62,(sea-560)/950-p.sunny*.55+(standX-.5)*.55+(clumpY-.5)*.45),openings=1-smooth(.8,.9,standY*.75+broadY*.25)*(1-dry)*.75;
 const rule=wild*(1-dry+shade*dry)*openings,known=Math.min(1,Math.max(0,p.cover[o+1]!)),wooded=Math.min(1,Math.max(0,p.cover[o+2]!)),rocky=smooth(.33,.45,p.tilt+(standX-.5)*.1+(clumpX-.5)*.09),water=p.cover[o]!<-.3||sea<SHORE_M?0:1;
 // Gardens, streets and creeks of a town keep their trees, most of all on the coast.
 const town=Math.min(1,Math.max(0,-p.cover[o+2]!))*known*(.32+.46*coast+.15*wet)*smooth(.42,.54,crownX*.55+clumpX*.45);
 return {trees:Math.max(town,(rule*(1-known)+wooded*known)*thin)*(1-rocky)*water,leafy:smooth(.6,.74,broadY*.45+standY*.55)*(1-smooth(-150,250,sea-by(420,900,850,1650)))*(1-dry*.55)*(1-smooth(.14,.25,p.tilt)*.5)*(town>0?0:1)+(town>0?.6:0)};
}

const translate=(source:string,wgsl:boolean)=>wgsl?source.replace(/\bvec3\(/g,'vec3f(').replace(/\bnum (\w+)=/g,'let $1: f32=').replace(/\btri (\w+)=/g,'let $1: vec3f=').replace(/\bu_/g,'uniforms.'):source.replace(/\bnum /g,'float ').replace(/\btri /g,'vec3 ').replace(/\bu_/g,'');
class HillForestPlugin extends MaterialPluginBase {
 constructor(material:Material,private readonly state:LandState,private readonly scene:Scene){super(material,'HillForest',206,undefined,true,true);}
 override getClassName():string{return 'HillForest';}
 override isCompatible(shaderLanguage:number):boolean{return shaderLanguage===0||shaderLanguage===1;}
 override getAttributes(attributes:string[]):void{attributes.push(LAND_PLACE,CARD);}
 override getUniforms(){const names=[...LAND_LOOK_UNIFORMS,'landEye'],list=names.map(name=>`uniform vec4 ${name};`).join('\n')+'\n';return {ubo:names.map(name=>({name,size:4,type:'vec4'})),vertex:'uniform vec4 landUp;uniform vec4 landEye;\n',fragment:list};}
 override bindForSubMesh(u:UniformBuffer):void{landLookUniforms(this.state,(name,a,b,c,d)=>u.updateFloat4(name,a,b,c,d));const eye=this.scene.activeCamera!.globalPosition;u.updateFloat4('landEye',eye.x,eye.y,eye.z,0);}
 override getCustomCode(shaderType:string,shaderLanguage=0):{[pointName:string]:string}|null{
  const wgsl=shaderLanguage===1;
  if(shaderType==='vertex'){
   const body=(card:string,position:string,ground:string,normal:string,add:string)=>translate(`\n{tri up=u_landUp.xyz;tri toward=normalize(u_landEye.xyz-${position});tri side=normalize(cross(up,toward));${add}${normal}=normalize(${ground}+up*${card}.y*.008+toward*.25-side*sign(${card}.x)*.4);}\n`,wgsl);
   return wgsl?{CUSTOM_VERTEX_DEFINITIONS:`attribute ${LAND_PLACE}: vec4f;attribute ${CARD}: vec4f;\nvarying vLandPlace: vec4f;varying vHillCard: vec4f;\n`,CUSTOM_VERTEX_UPDATE_WORLDPOS:body(`vertexInputs.${CARD}`,'worldPos.xyz','vertexInputs.normal','vertexOutputs.vNormalW',`worldPos=vec4f(worldPos.xyz-side*vertexInputs.${CARD}.x+up*vertexInputs.${CARD}.y,worldPos.w);`),CUSTOM_VERTEX_MAIN_END:`\nvertexOutputs.vLandPlace=vertexInputs.${LAND_PLACE};vertexOutputs.vHillCard=vertexInputs.${CARD};\n`}
    :{CUSTOM_VERTEX_DEFINITIONS:`attribute vec4 ${LAND_PLACE};attribute vec4 ${CARD};\nvarying vec4 vLandPlace;varying vec4 vHillCard;\n`,CUSTOM_VERTEX_UPDATE_WORLDPOS:body(CARD,'worldPos.xyz','normal','vNormalW',`worldPos.xyz+=up*${CARD}.y-side*${CARD}.x;`),CUSTOM_VERTEX_MAIN_END:`\nvLandPlace=${LAND_PLACE};vHillCard=${CARD};\n`};
  }
  if(shaderType!=='fragment')return null;
  const input=wgsl?'fragmentInputs.':'',v4=wgsl?'vec4f':'vec4';
  return {CUSTOM_FRAGMENT_DEFINITIONS:wgsl?'\nvarying vLandPlace: vec4f;varying vHillCard: vec4f;\n':'\nvarying vec4 vLandPlace;varying vec4 vHillCard;\n',
   // The painted tree gives light and shade; its colour is the land's own for the kind and the season.
   CUSTOM_FRAGMENT_UPDATE_DIFFUSE:translate(`\n{num tone=dot(baseColor.rgb,vec3(.3,.59,.11));num coast=1.-${input}vLandPlace.y-${input}vLandPlace.z-${input}vLandPlace.w;num leafy=step(.5,${input}vHillCard.w);
tri needles=u_landConifer.xyz*coast+u_landConifer2.xyz*${input}vLandPlace.y+u_landConifer3.xyz*${input}vLandPlace.z+u_landConifer4.xyz*${input}vLandPlace.w;
tri leaves=mix(u_landLeaf.xyz,u_landLeaf2.xyz,smoothstep(.35,.65,fract(${input}vHillCard.z*7.)));
num lies=clamp((${input}vLandPlace.x-(u_landSnow.x*coast+u_landSnow.y*${input}vLandPlace.y+u_landSnow.z*${input}vLandPlace.z+u_landSnow.w*${input}vLandPlace.w))/420.+.5,0.,1.);
tri shown=mix(mix(needles,leaves,leafy)*(.35+tone*mix(4.6,2.9,leafy))*(.7+.6*${input}vHillCard.z),vec3(.78,.82,.88),lies*lies*(3.-2.*lies)*mix(.6,.3,leafy)*smoothstep(.16,.36,tone));
baseColor=${v4}(pow(shown,vec3(1./2.2)),baseColor.a);}\n`,wgsl)};
 }
}

interface Ground {readonly mesh:Mesh}
interface Stand {mesh:Mesh;full:number;key?:string}
export class HillForest {
 readonly material:StandardMaterial;private readonly sheet:DynamicTexture;private readonly stands=new Set<Stand>();private readonly jobs:Array<{run:Generator<void,void,void>;held:()=>boolean}>=[];private painted=0;private share=0;private groupSource?:HTMLCanvasElement;
 constructor(private readonly scene:Scene,state:LandState,private readonly kind:ForestKind=HILL_TREES){
  this.sheet=new DynamicTexture('hill-forest-sheet',{width:CELL_PX*COLUMNS,height:CELL_PX},scene,true);this.sheet.hasAlpha=true;
  const m=new StandardMaterial('hill-forest',scene);m.diffuseColor=Color3.White();m.specularColor=Color3.Black();m.ambientColor=new Color3(1,1,1);m.backFaceCulling=false;m.diffuseTexture=this.sheet;m.useAlphaFromDiffuseTexture=true;m.transparencyMode=Material.MATERIAL_ALPHATEST;m.alphaCutOff=.3;
  new HillForestPlugin(m,state,scene);this.material=m;
 }
 /** Share of the trees drawn, by the graphics level: 0 draws none. */
 setShare(share:number):void{if(share===this.share)return;this.share=share;for(const s of this.stands)this.trim(s);}
 private on=true;/** Changes whenever a stand of trees comes or goes. */revision=0;
 get meshes():Mesh[]{return [...this.stands].map(s=>s.mesh);}
 setEnabled(on:boolean):void{if(on===this.on)return;this.on=on;for(const s of this.stands)this.trim(s);}
 private readonly hidden=new Set<string>();
 /** Trees whose ground is not drawn, or is drawn coarser for now, are not either: they would hang in the air. */
 show(key:string,on:boolean):void{if(on!==this.hidden.has(key))return;if(on)this.hidden.delete(key);else this.hidden.add(key);for(const s of this.stands)if(s.key===key){this.trim(s);this.revision++;}}
 private trim(s:Stand):void{const count=Math.floor(s.full*this.share);s.mesh.setEnabled(this.on&&count>0&&!this.hidden.has(s.key??''));const part=s.mesh.subMeshes?.[0];if(part)part.indexCount=count*6;}
 /** Plants a tile's hillside meshes; a little each frame (`update`). Returns what clears them again. */
 add(grounds:readonly Ground[],key:string):()=>void{
  let held=true;const made:Stand[]=[];
  const job={held:()=>held,run:this.plant(grounds,key,stand=>{stand.key=key;made.push(stand);this.stands.add(stand);this.trim(stand);this.revision++;})};
  this.jobs.push(job);
  return ()=>{
   if(!held)return;held=false;
   // Minimum skips update entirely. Retire the job here, including any
   // suspended generator's geometry, rather than keeping unloaded terrain.
   const at=this.jobs.indexOf(job);if(at!==-1){this.jobs.splice(at,1);job.run.return();}
   for(const s of made)if(this.stands.delete(s)){s.mesh.dispose(false,false);this.revision++;}
   made.length=0;
  };
 }
 update(budgetMs=2):void{
  if(this.share<=0)return;
  if(this.painted<COLUMNS){this.paint(this.painted++);return;}
  const start=performance.now();
  while(this.jobs.length&&performance.now()-start<budgetMs){const job=this.jobs[0]!;if(!job.held()||job.run.next().done)this.jobs.shift();}
 }
 get idle(){return this.share<=0||this.painted===COLUMNS&&!this.jobs.length;}
 private paint(i:number):void{
  const sheet=this.sheet.getContext();
  if(i>=SHEET.length){
   if(!this.kind.group||!this.groupSource)return;
   // Use all eight existing GPU cells for rows, not single trees which the
   // far forest never draws. One family per frame, then release the CPU strip.
   const leafy=i>SHEET.length;
   paintMountainRows(sheet as unknown as CanvasRenderingContext2D,this.groupSource,leafy);
   this.sheet.update();
   if(leafy)this.groupSource=undefined;
   return;
  }
  const canvas=typeof document==='undefined'?null:document.createElement('canvas'),ctx=canvas?.getContext('2d',{willReadFrequently:true});if(!canvas||!ctx)return;canvas.width=canvas.height=CELL_PX;
  paintFoliageVariant(FOLIAGE_SPECIES.findIndex(s=>s.key===SHEET[i]),ctx as CanvasRenderingContext2D,CELL_PX);
  if(this.kind.group){
   if(!this.groupSource){this.groupSource=document.createElement('canvas');this.groupSource.width=CELL_PX*SHEET.length;this.groupSource.height=CELL_PX;}
   this.groupSource.getContext('2d')?.drawImage(canvas,i*CELL_PX,0);
  }else{sheet.drawImage(canvas as never,i*CELL_PX,0);this.sheet.update();}
 }
 private *plant(grounds:readonly Ground[],key:string,done:(stand:Stand)=>void):Generator<void,void,void>{
  const {kind}=this,trees:number[]=[];let work=0;const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  let anchor:Vector3|null=null;
  for(const {mesh} of grounds){
   const p=mesh.getVerticesData(VertexBuffer.PositionKind),n=mesh.getVerticesData(VertexBuffer.NormalKind),place=mesh.getVerticesData(LAND_PLACE),cover=mesh.getVerticesData(LAND_COVER),t=mesh.getIndices();if(!p||!n||!place||!cover||!t)continue;
   anchor??=mesh.position.clone();const point={x:0,z:0,tilt:0,sunny:0,place:new Float64Array(4),cover:new Float64Array(4)};
   for(let i=0;i+2<t.length;i+=3){
    const a=t[i]!,b=t[i+1]!,c=t[i+2]!,far=Math.min(cover[a*4+3]!,cover[b*4+3]!,cover[c*4+3]!);if(Math.max(cover[a*4+3]!,cover[b*4+3]!,cover[c*4+3]!)<kind.fromM)continue;
    const ax=p[a*3]!,az=p[a*3+2]!,ux=p[b*3]!-ax,uz=p[b*3+2]!-az,vx=p[c*3]!-ax,vz=p[c*3+2]!-az,flat=Math.abs(ux*vz-uz*vx)/2;
    // The same trees each time: the numbers come from the triangle's place.
    let seed=(Math.imul(Math.round((ax+mesh.position.x)*10),374761393)^Math.imul(Math.round((az+mesh.position.z)*10),668265263)^Math.imul(i,2246822519))>>>0;
    const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;let h=seed;h=Math.imul(h^(h>>>15),2246822519);h^=h>>>13;return (h>>>0)/4294967296;};
    const count=Math.floor(flat/kind.cardM2+rand());
    for(let k=0;k<count;k++){
     let u=rand(),v=rand();if(u+v>1){u=1-u;v=1-v;}const w=1-u-v,at=(list:ArrayLike<number>,size:number,o:number)=>list[a*size+o]!*w+list[b*size+o]!*u+list[c*size+o]!*v;
     if(far<kind.fromM+40&&at(cover,4,3)<kind.fromM+rand()*40)continue;
     const x=at(p,3,0),y=at(p,3,1),z=at(p,3,2);point.x=x+mesh.position.x;point.z=z+mesh.position.z;point.tilt=1-Math.min(1,Math.abs(at(n,3,1)));point.sunny=-at(n,3,2);for(let j=0;j<4;j++){point.place[j]=at(place,4,j);point.cover[j]=at(cover,4,j);}
     const here=treesAt(point);if(here.trees<.35+rand()*.35)continue;
     const leafy=here.leafy>rand(),dry=point.place[1]!,rockies=point.place[3]!,wet=point.place[2]!,pick=rand();
     const drawn=kind.group?mountainRowColumn(leafy,pick):leafy?rockies+dry+wet*.4>rand()?5:4:dry>.5?pick<.55?3:0:rockies>rand()?2:wet>.5?pick<.4?2:pick<.7?1:0:pick<.5?0:1;
     const tall=(leafy?11+9*rand():dry>.5?12+13*rand():14+18*rand()*(1-rockies*.35))*(.55+.45*Math.min(1,here.trees*1.3));
     const crownTone=rand()
     const crownHeight=kind.group?tall*(.84+.4*crownTone):tall
     trees.push(x,y,z,crownHeight,drawn,crownTone,point.place[0]!,dry,wet,rockies,rand(),at(n,3,0),at(n,3,1),at(n,3,2));
     min[0]=Math.min(min[0]!,x);min[1]=Math.min(min[1]!,y);min[2]=Math.min(min[2]!,z);
     max[0]=Math.max(max[0]!,x);max[1]=Math.max(max[1]!,y);max[2]=Math.max(max[2]!,z);
    }
    if((work+=count+1)>192){work=0;yield;}
   }
  }
  const count=trees.length/14;if(!count||!anchor)return;
  // Shuffled, so that a lighter level draws the first part and still has a whole forest.
  const order=new Uint32Array(count);
  for(let i=0;i<count;i++)order[i]=i*14+10;
  yield;
  sortedOffsets(trees,order,new Uint32Array(count),new Uint32Array(4*256));
  yield;
  const widths=SHEET.map(key=>FOLIAGE_SPECIES.find(s=>s.key===key)!.cardWidthM/21);
  const positions=new Float32Array(count*12),normals=new Float32Array(count*12),uvs=new Float32Array(count*8),place=new Float32Array(count*16),card=new Float32Array(count*16),/* One width of index for every stand: WebGPU makes a shader for each width, and a second one came in the middle of a drive. */indices=new Uint32Array(count*6);
  for(let k=0;k<count;k++){
   const o=order[k]!-10,tall=trees[o+3]!,column=trees[o+4]!,shade=trees[o+5]!,half=kind.group?kind.group*(.8+.4*shade)/2:widths[column]!*tall*(.9+.25*shade)/2,turn=shade*13%1>.5;
   for(let c=0;c<4;c++){
    const v=k*4+c,right=c===1||c===2,top=c>1;positions[v*3]=trees[o]!;positions[v*3+1]=trees[o+1]!-.6;positions[v*3+2]=trees[o+2]!;for(let j=0;j<3;j++)normals[v*3+j]=trees[o+11+j]!;
    uvs[v*2]=(column+(right!==turn?.985:.015))/COLUMNS;uvs[v*2+1]=top?.995:.005;for(let j=0;j<4;j++)place[v*4+j]=trees[o+6+j]!;
    card[v*4]=right?half:-half;card[v*4+1]=top?tall*1.03:0;card[v*4+2]=shade;card[v*4+3]=(kind.group?mountainRowLeafy(column):column===4||column===5)?1:0;
   }
   const j=k*6;
   indices[j]=indices[j+3]=k*4;indices[j+1]=k*4+1;indices[j+2]=indices[j+4]=k*4+2;indices[j+5]=k*4+3;
   if(k%512===511)yield;
  }
  yield;
  const mesh=new Mesh(`hill-forest-${key}`,this.scene),data=new VertexData();data.positions=positions;data.normals=normals;data.uvs=uvs;data.indices=indices;data.applyToMesh(mesh,false);
  mesh.setVerticesData(LAND_PLACE,place,false,4);mesh.setVerticesData(CARD,card,false,4);mesh.material=this.material;mesh.parent=grounds[0]!.mesh.parent;mesh.position.copyFrom(anchor);mesh.isPickable=false;mesh.receiveShadows=false;if(kind.layerMask!==undefined)mesh.layerMask=kind.layerMask;
  const wide=12+kind.group/2;mesh.setBoundingInfo(new BoundingInfo(new Vector3(min[0]!-wide,min[1]!-2,min[2]!-wide),new Vector3(max[0]!+wide,max[1]!+40,max[2]!+wide)));
  done({mesh,full:count});
 }
 dispose():void{for(const s of this.stands)s.mesh.dispose(false,false);this.stands.clear();this.jobs.length=0;this.groupSource=undefined;this.material.dispose();this.sheet.dispose();}
}
