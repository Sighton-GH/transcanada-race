import {treeBounds,withinReach,type TreeBounds} from './tree-bounds';
/**
 * Every tree of the world: the planted ones (chosen by the tree budget) and the drawn-only forest behind them.
 *
 * Far trees are one draw a terrain tile. Around the camera the nearest are swapped for near models, blended over a few
 * metres, and those within reach of the sun's shadow maps throw a shadow: one upright silhouette each, turned to the sun,
 * all in one draw. Season, snow and the mix of kinds (src/world/forest-mix.ts) are numbers on the tree, so a new season
 * compiles nothing and loads nothing.
 */
import {Frustum} from '@babylonjs/core/Maths/math.frustum';
import type {Plane} from '@babylonjs/core/Maths/math.plane';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import type {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Material} from '@babylonjs/core/Materials/material';
import {Color3} from '@babylonjs/core/Maths/math.color';
import {Matrix,Vector3} from '@babylonjs/core/Maths/math.vector';
import {BoundingInfo} from '@babylonjs/core/Culling/boundingInfo';
import type {Scene} from '@babylonjs/core/scene';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {SceneryLook} from '../scenery-look';
import {snowLineM} from '../../world/snow-line';
import {drawnSpecies,forestMix,formOf,FOREST_SPECIES,habitOf,type ForestMix,type ForestSpecies} from '../../world/forest-mix';
import type {TreeSpecies} from '../../world/vegetation-spec';
import {trials} from '../../trials/pack-1'
import {TREE_FILES,TREE_SHEET,TREE_TABLE} from '../generated/trees';
import {CHANGE_ENDS,ForestPlugin,LYING_RISE,nearReachOf,smoothEdges,type ForestState} from './forest-shaders';
import {FILL_STRIDE} from './forest-fill';
import {Verge} from './verge';
import {fallRevision,falls,landFalls,leanCard,tilt,type Fall} from '../../world/tree-fall';
import {CloseTrees} from './close-trees';
import {CLOSE_WHOLE} from './close-reach';
import {PLANTED_WHOLE} from '../vegetation-selection';
import type {SolidLand} from '../../world/solid-land';

/** Where a tile lies: its longitude and latitude, and what to add to a height in the route's frame for metres above the sea. */
export interface ForestGround {readonly lon:number;readonly lat:number;readonly seaOffsetM:number}
/** One tree as it is drawn. `y` is the ground under it. */
export interface ForestTree {readonly source?:object;readonly x:number;readonly y:number;readonly z:number;readonly heightM:number;readonly model:number;readonly species:ForestSpecies;readonly own:number;readonly widthScale:number;readonly aboveSeaM:number;readonly crowd:number;readonly lon:number;readonly lat:number}

/** Share of a tree's leaves and wood left out where it stands between an outside camera and the car: the car shows through, and the tree is still there to be seen. */
export const THINNED=.62;
/** By level of detail: share of the drawn-only forest, how far near models reach (m) and how many there are, how far trees throw shadows (m) and how many do. */
export const FOREST_LEVELS:readonly {readonly fill:number;readonly nearM:number;readonly near:number;readonly shadowM:number;readonly shadows:number}[]=[
 {fill:0,nearM:0,near:0,shadowM:0,shadows:0},
 {fill:.1,nearM:0,near:0,shadowM:70,shadows:160},
 {fill:.28,nearM:24,near:14,shadowM:130,shadows:700},
 {fill:.5,nearM:60,near:150,shadowM:220,shadows:2600},
 {fill:.78,nearM:85,near:180,shadowM:360,shadows:5000},
 {fill:1,nearM:125,near:380,shadowM:520,shadows:8000},
];
/** Height of a tree model at scale 1 (CARD_TREE_HEIGHT_M). */
const MODEL_HEIGHT_M=20.3;
const MODEL_INDEX=new Map(TREE_TABLE.map((row,i)=>[row.key,i]));
export function modelIndex(name:string):number{const i=MODEL_INDEX.get(name);if(i===undefined)throw new Error(`No tree model ${name}`);return i;}
const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v)),fraction=(v:number)=>v-Math.floor(v);

/** Leaf colour in fall (display RGB) and how far a tree turns; kinds not listed stay as they are. */
const FALL:Readonly<Partial<Record<ForestSpecies,readonly [readonly [number,number,number],readonly [number,number,number],number]>>>={
 'bigleaf-maple':[[.86,.66,.16],[.74,.45,.12],.95],'vine-maple':[[.86,.42,.12],[.72,.17,.08],1],'black-cottonwood':[[.88,.72,.2],[.72,.6,.2],.95],'red-alder':[[.5,.52,.2],[.55,.45,.2],.5],
 'lombardy-poplar':[[.86,.72,.2],[.62,.62,.2],.85],'trembling-aspen':[[.96,.74,.13],[.93,.58,.11],1],'paper-birch':[[.93,.74,.18],[.84,.6,.15],1],'western-larch':[[.88,.68,.2],[.8,.55,.17],1],willow:[[.8,.7,.24],[.62,.6,.24],.8]};
const DECIDUOUS:ReadonlySet<ForestSpecies>=new Set(['bigleaf-maple','vine-maple','black-cottonwood','red-alder','lombardy-poplar','trembling-aspen','paper-birch','western-larch','willow']);
/** Share of the low brush that blossoms white in spring (saskatoon, choke cherry, dogwood). */
const BLOSSOM_SHARE=.3;
export interface TreeDress {/** Bare branches. */readonly bare:boolean;/** Colour the leaves turn to (display RGB) and how far. */readonly look:readonly [number,number,number,number]}
const PLAIN:TreeDress={bare:false,look:[.4,.5,.2,0]},BARE:TreeDress={bare:true,look:[0,0,0,0]};
/** What a tree wears: `own` is its own number 0..1. Spring climbs the mountains late, and fall comes to high ground first. */
export function treeDress(species:ForestSpecies,look:SceneryLook,own:number,aboveSeaM:number,lon:number,lat?:number):TreeDress{
 const a=fraction(own*7.13);
 if(!DECIDUOUS.has(species)){
  // New shoots lighten conifers a little in spring.
  return look==='spring'&&habitOf(species)==='conifer'?{bare:false,look:[.42,.56,.2,.1+.14*a]}:PLAIN;
 }
 if(look==='winter'||look==='christmas')return BARE;
 if(look==='summer')return {bare:false,look:[.5,.58,.2,.12*a]};
 const b=fraction(own*3.71),over=aboveSeaM-snowLineM(look,lon,lat);
 if(look==='spring'){
  if(over>-250+120*a)return BARE;
  if(habitOf(species)==='shrub'&&b<BLOSSOM_SHARE)return {bare:false,look:[1.25,1.22,1.16,.88]};
  return {bare:false,look:[.62,.72,.22,.35+.35*a]};
 }
 const [from,to,turned]=FALL[species]!;if(b>.93||over>-150+200*a)return BARE;
 const share=clamp(turned*(.62+.55*a),0,1);return {bare:false,look:[from[0]+(to[0]-from[0])*b,from[1]+(to[1]-from[1])*b,from[2]+(to[2]-from[2])*b,share]};
}
/** The mix of kinds in bands of height, so a tile asks forest-mix.ts a few times and not once a tree. */
export class GroundMix {
 private readonly bands=new Map<number,ForestMix>();
 constructor(readonly ground:ForestGround){}
 at(aboveSeaM:number):ForestMix{const band=Math.round(aboveSeaM/50);let mix=this.bands.get(band);if(!mix)this.bands.set(band,mix=forestMix({lon:this.ground.lon,lat:this.ground.lat,heightM:band*50}));return mix;}
}
/** A planted tree as it is drawn: often another kind that grows at this very place, of the same build (forest-mix.ts). */
export function dressPlanted(tree:{readonly x:number;readonly y:number;readonly z:number;readonly heightM:number;readonly widthScale:number;readonly species:TreeSpecies},own:number,mix:GroundMix):ForestTree{
 const aboveSeaM=tree.y+mix.ground.seaOffsetM,species=drawnSpecies(tree.species,mix.at(aboveSeaM),fraction(own*13.7),fraction(own*29.3));
 return {source:tree,x:tree.x,y:tree.y,z:tree.z,heightM:tree.heightM,model:modelIndex(formOf(species,tree.heightM,fraction(own*61.1))),species,own,widthScale:tree.widthScale,aboveSeaM,crowd:0,lon:mix.ground.lon,lat:mix.ground.lat};
}
/** The trees that may cast a shadow at one choice, in lists that are kept: thousands of them, several times a second, are too many objects to make and sort anew. */
export class Casters {
 count=0;readonly trees:ForestTree[]=[];/** Squared, metres. */distances=new Float32Array(1024);reaches=new Float32Array(1024);private order=new Float32Array(0);
 add(tree:ForestTree,distance2:number,reach:number):void{
  if(this.count===this.distances.length){const more=(a:Float32Array)=>{const b=new Float32Array(a.length*2);b.set(a);return b;};this.distances=more(this.distances);this.reaches=more(this.reaches);}
  this.trees[this.count]=tree;this.distances[this.count]=distance2;this.reaches[this.count++]=reach;
 }
 /** Leaves the nearest `most`, in the order they came. Returns the squared distance at which the first of the others stands. */
 keep(most:number):number{
  const {count,trees,distances:d,reaches}=this;if(count<=most)return Infinity;if(!most){this.count=0;return 0;}
  if(this.order.length<count)this.order=new Float32Array(d.length);
  // Quickselect: the distance with exactly `most` nearer ones or equals before it.
  const o=this.order;for(let i=0;i<count;i++)o[i]=d[i]!;
  let low=0,high=count-1;while(low<high){const pivot=o[(low+high)>>1]!;let i=low,j=high;while(i<=j){while(o[i]!<pivot)i++;while(o[j]!>pivot)j--;if(i<=j){const t=o[i]!;o[i++]=o[j]!;o[j--]=t;}}if(most<=j)high=j;else if(most>=i)low=i;else break;}
  const edge=o[most]!;let nearer=0;for(let i=0;i<count;i++)if(d[i]!<edge)nearer++;
  let equals=most-nearer,n=0;for(let i=0;i<count;i++)if(d[i]!<edge||d[i]===edge&&equals-->0){trees[n]=trees[i]!;d[n]=d[i]!;reaches[n++]=reaches[i]!;}
  this.count=n;return edge;
 }
}
/** How wide a tree's shade stands, by its distance: whole up to three quarters of its reach, nothing at the end. */
export function casterCoverage(distance:number,reach:number){
 const t=Math.max(0,Math.min(1,(1-distance/reach)*4))
 return t*t*(3-2*t)
}
export function fillTree(list:Float32Array,i:number,ground:ForestGround):ForestTree{
 const at=i*FILL_STRIDE,code=list[at+4]!,index=Math.floor(code),own=code-index,species=FOREST_SPECIES[index]!,heightM=list[at+3]!,y=list[at+1]!,shrub=habitOf(species)==='shrub';
 return {x:list[at]!,y,z:list[at+2]!,heightM,model:modelIndex(formOf(species,heightM,fraction(own*61.1))),species,own,widthScale:.86+.3*fraction(own*17.9),aboveSeaM:y+ground.seaOffsetM,crowd:shrub?0:.75,lon:ground.lon,lat:ground.lat};
}

/** How tall a tree is drawn, metres. */
export const drawnHeight=(t:ForestTree):number=>TREE_TABLE[t.model]!.heightM*t.heightM/MODEL_HEIGHT_M;

function quadIndices(n:number){
 const indices=n<16384?new Uint16Array(n*6):new Uint32Array(n*6);
 for(let i=0;i<n;i++){
  const v=i*4,j=i*6;
  indices[j]=indices[j+3]=v;indices[j+1]=v+1;indices[j+2]=indices[j+4]=v+2;indices[j+5]=v+3;
 }
 return indices;
}
/** One allocation per tile. A prefix of its quads is drawn as the tile grows. */
function cardStorage(n:number){
 return {position:new Float32Array(n*12),size:new Float32Array(n*16),dress:new Float32Array(n*16),tone:new Float32Array(n*16),indices:quadIndices(n),
  box:{min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]}};
}
type Cards=ReturnType<typeof cardStorage>;
/** Vertex numbers of the far cards of some trees, four corners each, around `anchor`. */
export function farCards(trees:readonly ForestTree[],look:SceneryLook,anchor:{x:number;y:number;z:number}){
 const cards=cardStorage(trees.length);
 writeCards(cards,0,trees,look,anchor);
 return cards;
}
function writeCards(cards:Cards,first:number,trees:readonly ForestTree[],look:SceneryLook,anchor:{x:number;y:number;z:number}){
 const {position,size,dress,tone,box:{min,max}}=cards;
 for(let k=0;k<trees.length;k++){
  const t=trees[k]!,i=first+k;
  const row=TREE_TABLE[t.model]!,scale=t.heightM/MODEL_HEIGHT_M,wear=treeDress(t.species,look,t.own,t.aboveSeaM,t.lon,t.lat),bare=wear.bare&&row.bare!==null,view=t.own*2%1<.5?0:1;
  const tile=(bare?TREE_SHEET.species*2+row.bare!*2:t.model*2)+view,mirror=fraction(t.own*5.3)<.5?-1:1,w=row.widthM*scale*t.widthScale,h=row.heightM*scale;
  const x=t.x-anchor.x,y=t.y-anchor.y-.1*scale-.12,z=t.z-anchor.z,shade=ownTone(t);
  for(let c=0;c<4;c++){
   const v=(i*4+c)*3,o=(i*4+c)*4;
   position[v]=x;position[v+1]=y;position[v+2]=z;
   size[o]=w;size[o+1]=h;size[o+2]=mirror*(tile+1);size[o+3]=c+Math.min(.99,t.own);
   dress.set(wear.look,o);tone.set(shade,o);
  }
  min[0]=Math.min(min[0]!,x-w/2);min[1]=Math.min(min[1]!,y);min[2]=Math.min(min[2]!,z-w/2);
  max[0]=Math.max(max[0]!,x+w/2);max[1]=Math.max(max[1]!,y+h);max[2]=Math.max(max[2]!,z+w/2);
 }
}
/** Own light (half is 1), warmth (half is neutral), crowding, height above the sea / 4000 m. */
function ownTone(t:ForestTree):[number,number,number,number]{return [.5*(.8+.34*fraction(t.own*23.3)),.5+(fraction(t.own*41.7)-.5)*.7,t.crowd,clamp(t.aboveSeaM/4000,0,1)];}

/** A staged tile owns writable cards. Planted trees need writable sizes only once a tree falls. */
interface FarBatch {readonly mesh:Mesh;count:number;sizes?:Float32Array;cards?:Cards}
const CARD_FIELDS=[[VertexBuffer.PositionKind,'position',12],['treeSize','size',16],['treeLook','dress',16],['treeTone','tone',16]] as const;
/** The drawn-only forest of a tile, in parts that each hold trees from all over it: a lighter level draws fewer parts, and one part is made a frame. */
interface FillTile {readonly list:Float32Array;readonly ground:ForestGround;readonly parts:{trees:ForestTree[];batch:FarBatch;bounds:TreeBounds}[]}
export const FILL_PARTS=10;
/** The near models are chosen anew when the camera has gone this far ahead, metres, or so far aside; it goes at most so far in a frame. */
const CHOOSE_M=10,ASIDE_M=2,STEP_AT_MOST_M=3;
/** How fast the change-over between model and picture moves, metres for each metre the camera goes and metres a frame; and how many models more than usual may stand meanwhile. */
const REACH_PACE=.2,REACH_CREEP_M=.05,NEAR_SPARE=2;
type TreeBuffers=[string,Float32Array,number][];
interface NearModel {readonly mesh:Mesh;readonly radius:number;readonly bottom:number;readonly top:number;batch?:{trees:ForestTree[];data:TreeBuffers}}
interface MirrorStand {mesh:Mesh;data:TreeBuffers;trees:ForestTree[];revision:number;selection:number}
interface MirrorView {stands:(MirrorStand|undefined)[];dispose():void}
type MirrorCull=(mirror:BaseTexture,eye:Vector3,planes:readonly Plane[])=>Mesh|null;
const mirrorCull=new WeakMap<AbstractMesh,MirrorCull>();
/** Called with the actual cropped reflection, before rejecting a mesh hidden from the driver's forward view. */
export function mirrorTrees(mesh:AbstractMesh,mirror:BaseTexture,eye:Vector3,planes:readonly Plane[]):AbstractMesh|null{
 const cull=mirrorCull.get(mesh);
 return cull?cull(mirror,eye,planes):mesh;
}
/** Reserve space in powers of two. The draw count and the upload are always limited to live instances. */
function treeBuffers(count:number):TreeBuffers{
 const room=Math.max(4,2**Math.ceil(Math.log2(count)));
 return [['matrix',new Float32Array(room*16),16],['treeSpot',new Float32Array(room*4),4],
         ['treeLook',new Float32Array(room*4),4],['treeTone',new Float32Array(room*4),4]];
}
function sendTrees(mesh:Mesh,data:TreeBuffers,count:number,fresh:boolean):void{
 if(fresh)for(const [kind,array,stride] of data)mesh.thinInstanceSetBuffer(kind,array,stride,false);
 else for(const [kind] of data)mesh.thinInstancePartialBufferUpdate(kind,count,0);
 mesh.thinInstanceCount=count;
 // Babylon invalidates the lazy Matrix[] readback on a replacement, but not when updating an existing buffer.
 mesh._thinInstanceDataStorage.worldMatrices=null;
}
export class Forest {
 readonly state:ForestState={farColour:null,farShape:null,nearColour:null,nearShape:null,vergeColour:null,vergeShape:null,vergeReachM:0,bladeReachM:0,nearReachM:0,plantedReachM:0,closeReachM:0,timeS:0,windy:.35,snowLineM:9e3,snowAll:0,lean:{x:0,z:0},car:{x:0,y:0,z:0},clear:0,smooth:false};
 readonly farMaterial:StandardMaterial;/** The far pictures of the planted trees, which end where the tree budget does. */readonly plantedMaterial:StandardMaterial;readonly nearMaterial:StandardMaterial;private readonly shadowMaterial:StandardMaterial;
 /** Silhouettes for the sun's shadow maps; nothing in the view itself. */
 readonly shadowMesh:Mesh;
 private readonly planted:FarBatch;private readonly tiles=new Map<string,FillTile>();readonly verge:Verge;
 /** Solid trees near the camera that the level leaves out of the forest: what stops the car is drawn at every level. */
 readonly close:CloseTrees;
 /** How far the pictures of felled trees lean now, the models near the camera by tree with their numbers, and those of them that lean. */
 private leaning=new WeakMap<ForestTree,number>();private grounded=new WeakMap<ForestTree,Fall>();private seenFall=-1;private nearAt=new Map<ForestTree,number>();private readonly matrices:Float32Array[]=[];private readonly tilted=new Map<ForestTree,{base:Float32Array;angle:number}>();
 /** Trees that fall or lie (src/world/tree-fall.ts): each picture and each model turns about its foot. */
 private updateFalls():void{
  if(this.seenFall===fallRevision)return;this.seenFall=fallRevision;const cards=new Set<FarBatch>(),models=new Set<number>();
  const stand=(t:ForestTree,fall:Fall|undefined)=>{
   const i=this.nearAt.get(t),angle=fall?.angle??0;if(i===undefined)return;
   const matrix=this.matrices[t.model]!;let was=this.tilted.get(t);if((was?.angle??0)===angle)return;
   if(!was)this.tilted.set(t,was={base:matrix.slice(i*16,i*16+16),angle});was.angle=angle;matrix.set(was.base,i*16);if(fall){tilt(matrix,i*16,fall);matrix[i*16+13]!+=TREE_TABLE[t.model]!.widthM*t.heightM/MODEL_HEIGHT_M*t.widthScale*LYING_RISE*Math.sin(angle);}models.add(t.model);
  };
  const lean=(t:ForestTree,fall:Fall|undefined,card:(angle:number)=>void)=>{
   const was=this.leaning.get(t),angle=fall?.angle??0;stand(t,fall);if((was??0)===angle)return;
   // Rebuild the shadow batch only at lift-off and landing, never on each animation tick.
   if(fall&&angle>=(fall.rest??Math.PI/2)){this.grounded.set(t,fall);this.at=null;}
   else this.grounded.delete(t);
   card(angle);if(fall)this.leaning.set(t,angle);else this.leaning.delete(t);if(!fall||was===undefined)this.at=null;
  };
  const inBatch=(batch:FarBatch,i:number,t:ForestTree,fall:Fall|undefined)=>lean(t,fall,()=>{
   const sizes=this.sizes(batch);leanCard(sizes,i,drawnHeight(t),fall);
   if(batch.cards)this.uploadCards(batch.mesh,'treeSize',sizes,i*16,(i+1)*16);
   else cards.add(batch);
  });
  this.plantedTrees.forEach((t,i)=>{const fall=t.source&&falls.get(t.source);if(fall||this.leaning.has(t))inBatch(this.planted,i,t,fall);});
  for(const [list,down] of landFalls){
   const tile=[...this.tiles.values()].find(t=>t.list===list),n=Math.floor(list.length/FILL_STRIDE);
   for(const [i,fall] of down){
    const k=tile?tile.parts.findIndex((_,k)=>i<Math.floor(n*(k+1)/FILL_PARTS)):-1;
    if(k>=0){const part=tile!.parts[k]!,at=i-Math.floor(n*k/FILL_PARTS);inBatch(part.batch,i,part.trees[at]!,fall);}
    else{const t=this.close.treeAt(list,i);if(t)lean(t,fall,()=>this.close.lean(t,fall));}
   }
  }
  for(const batch of cards)batch.mesh.updateVerticesData('treeSize',batch.sizes!);this.close.leant();
  for(const index of models){
   const {mesh}=this.models[index]!;
   mesh.thinInstanceBufferUpdated('matrix');mesh._thinInstanceDataStorage.worldMatrices=null;
  }
 }
 /** The sizes of a batch, to be written anew: it gets a buffer that can be when its first tree falls. */
 private sizes(batch:FarBatch):Float32Array{
  if(batch.sizes)return batch.sizes;const data=Float32Array.from(batch.mesh.getVerticesData('treeSize')!);
  batch.mesh.setVerticesBuffer(new VertexBuffer(this.scene.getEngine(),data,'treeSize',true,false,4));return batch.sizes=data;
 }
 private plantedTrees:readonly ForestTree[]=[];private readonly models:(NearModel|undefined)[]=[];private bytes:ArrayBuffer|null=null;
 private nearAssetsReady=false;private nearMeshesReady=false;
 private detail=0;private half:boolean|null=null;private look:SceneryLook='summer';private lon=-122;/** Where the near models were chosen, and the way the camera was going (nothing: it stood). */
 private at:{x:number;z:number;azimuth:number;goX:number;goZ:number}|null=null;private reachTo=0;private mostReach=0;private eye:{x:number;z:number}|null=null;private disposed=false;
 private readonly sheets=new Set<Texture>();
 private readonly pendingSheets=new Map<'farColour'|'farShape'|'nearColour'|'nearShape',Texture>();
 /** A swept crown including boughs, the ground tilt, wind, and rounding at either end of the route.
  * Falling trunks can point any way. Keep those until a new selection removes them. */
 private inView(t:ForestTree,model:NearModel,eye:Vector3,planes:readonly Plane[]):boolean{
  if(this.leaning.has(t))return true;
  const origin=this.parent.position,x=t.x+origin.x,y=t.y+origin.y-.05,z=t.z+origin.z;
  const scale=t.heightM/MODEL_HEIGHT_M,h=TREE_TABLE[t.model]!.heightM*scale,reach=this.state.nearReachM;
  if(reach>1&&(x-eye.x)**2+(z-eye.z)**2>(reach*CHANGE_ENDS*nearReachOf(h)+.5)**2)return false;
  const lean=this.state.lean,high=model.top*scale,radius=(model.radius*t.widthScale-model.bottom)*scale+1+.01*high;
  for(let i=0;i<planes.length;i++){
   const {normal:n,d}=planes[i]!;
   if(n.x*x+n.y*y+n.z*z+d+Math.max(0,(n.y+n.x*lean.x+n.z*lean.z)*high)<-radius)return false;
  }
  return true;
 }
 private readonly mirrors=new Map<BaseTexture,MirrorView>();
 private readonly slots:number[]=[];
 private selection=0;
 private mirrorView(texture:BaseTexture):MirrorView{
  const known=this.mirrors.get(texture);if(known)return known;
  const stands:(MirrorStand|undefined)[]=[];
  const dispose=()=>{
   texture.onDisposeObservable.removeCallback(dispose);
   for(const stand of stands)stand?.mesh.dispose();
   this.mirrors.delete(texture);
  };
  texture.onDisposeObservable.add(dispose);
  const view={stands,dispose};this.mirrors.set(texture,view);return view;
 }
 /** WebGPU can submit the driver and all reflections together. Share the model geometry, but keep
  * independent instance buffers so one upload cannot overwrite another pass's pending draw. */
 private mirrorMesh(source:Mesh):Mesh{
  const mesh=this.scene._executeWithBlockedEntityCollection(true,()=>new Mesh(source.name,this.scene));
  mesh.parent=this.parent;mesh.material=source.material;mesh.isPickable=false;mesh.receiveShadows=false;
  mesh.alwaysSelectAsActiveMesh=true;mesh.doNotSyncBoundingInfo=true;
  for(const kind of [VertexBuffer.PositionKind,VertexBuffer.NormalKind,'treeAt','treePart']){
   const buffer=source.getVertexBuffer(kind)!;
   mesh.setVerticesBuffer(buffer.getWrapperBuffer().createVertexBuffer(kind,0,buffer.getSize()));
  }
  const indices=source.geometry!.getIndexBuffer()!;
  indices.references++; // Each geometry releases one reference at disposal.
  mesh.setIndexBuffer(indices,source.getTotalVertices(),source.getTotalIndices(),indices.is32Bits);
  return mesh;
 }
 private reflected(index:number,model:NearModel,texture:BaseTexture,eye:Vector3,planes:readonly Plane[]):Mesh|null{
  // Rehearsal draws the complete source, with exactly the same vertex layout, material and render target.
  if(!this.singleView||!model.batch)return model.mesh;
  const {trees,data:source}=model.batch,slots=this.slots;slots.length=0;
  for(let i=0;i<trees.length;i++)if(this.inView(trees[i]!,model,eye,planes))slots.push(i);
  const count=slots.length;if(!count)return null;
  const {stands}=this.mirrorView(texture);
  const previous=stands[index];
  const stand:MirrorStand=previous&&previous.data[0]![1].length>=count*16?previous:
   (stands[index]={mesh:previous?.mesh??this.mirrorMesh(model.mesh),data:treeBuffers(count),trees:[],revision:-1,selection:-1});
  const {mesh,data,trees:seen}=stand;
  if(stand.selection===this.selection&&stand.revision===fallRevision&&seen.length===count){
   let same=true;
   for(let i=0;i<count;i++)if(seen[i]!==trees[slots[i]!]){same=false;break;}
   if(same)return mesh;
  }
  stand.revision=fallRevision;stand.selection=this.selection;seen.length=count;
  for(let i=0;i<count;i++)seen[i]=trees[slots[i]!]!;
  for(let k=0;k<data.length;k++){
   const [,out,stride]=data[k]!,input=source[k]![1];
   for(let i=0;i<count;i++){
    const a=slots[i]!*stride,b=i*stride;
    for(let j=0;j<stride;j++)out[b+j]=input[a+j]!;
   }
  }
  sendTrees(mesh,data,count,stand!==previous);
  return mesh;
 }
 /** Pack the visible trees at the start of each existing species buffer. Keep the full selection,
  * identity and fall matrices for reflections, rehearsal and camera turns. */
 private readonly beforeDraw=()=>{
  const camera=this.scene.activeCamera;
  const planes=this.singleView&&camera?this.planes:null;
  if(planes&&camera){
   camera.getViewMatrix().multiplyToRef(camera.getProjectionMatrix(),this.viewProjection);
   Frustum.GetPlanesToRef(this.viewProjection,planes,this.scene.getEngine().isNDCHalfZRange);
  }
  for(const model of this.models){
   if(!model?.batch||!model.mesh.isEnabled(false))continue;
   const {mesh,batch:{trees,data}}=model;
   let count=0,dirty=false;
   if(!planes||!camera)count=trees.length;
   else for(let i=0;i<trees.length;i++){
    const t=trees[i]!;
    if(!this.inView(t,model,camera.globalPosition,planes))continue;
    if(count!==i){
     const other=trees[count]!;
     trees[count]=t;trees[i]=other;this.nearAt.set(t,count);this.nearAt.set(other,i);
     for(const [,array,stride] of data)for(let k=0;k<stride;k++){
      const a=count*stride+k,b=i*stride+k,tmp=array[a]!;
      array[a]=array[b]!;array[b]=tmp;
     }
     dirty=true;
    }
    count++;
   }
   const upload=dirty||count>mesh.thinInstanceCount;
   mesh.isVisible=count>0;
   // Zero instances would select the uninstanced shader.
   if(upload)sendTrees(mesh,data,count,false);
   else if(count&&count!==mesh.thinInstanceCount){
    mesh.thinInstanceCount=count;mesh._thinInstanceDataStorage.worldMatrices=null;
   }
  }
 };
 private readonly viewProjection=Matrix.Identity();
 private readonly planes=Frustum.GetPlanes(this.viewProjection);
 singleView=false;
 constructor(private readonly scene:Scene,private readonly parent:TransformNode,private readonly load:(url:string)=>Promise<ArrayBuffer>=async url=>(await fetch(url)).arrayBuffer()){
  scene.onBeforeRenderObservable.add(this.beforeDraw);
  const plain=(name:string)=>{const m=new StandardMaterial(name,scene);m.diffuseColor=Color3.White();m.specularColor=Color3.Black();m.backFaceCulling=false;m.transparencyMode=Material.MATERIAL_OPAQUE;return m;};
  this.farMaterial=plain('forest-far');new ForestPlugin(this.farMaterial,'far',this.state);this.plantedMaterial=plain('forest-planted-far');new ForestPlugin(this.plantedMaterial,'far',this.state,true);smoothEdges(this.plantedMaterial,this.state);this.nearMaterial=plain('forest-near');new ForestPlugin(this.nearMaterial,'near',this.state);smoothEdges(this.farMaterial,this.state);smoothEdges(this.nearMaterial,this.state);
  this.shadowMaterial=plain('forest-shadow');this.shadowMaterial.transparencyMode=Material.MATERIAL_ALPHATEST;this.shadowMaterial.useAlphaFromDiffuseTexture=true;this.shadowMaterial.alphaCutOff=.4;
  this.planted=this.batch('forest-planted');this.planted.mesh.material=this.plantedMaterial;this.verge=new Verge(scene,parent,this.state);this.close=new CloseTrees(scene,parent,this.farMaterial);
  this.shadowMesh=new Mesh('forest-shadows',scene);this.shadowMesh.parent=parent;this.shadowMesh.material=this.shadowMaterial;this.shadowMesh.isPickable=false;this.shadowMesh.visibility=0;this.shadowMesh.setEnabled(false);
 }
 get meshes():Mesh[]{return [this.planted.mesh,this.shadowMesh];}
 get materials():StandardMaterial[]{return [this.farMaterial,this.plantedMaterial,this.nearMaterial,this.shadowMaterial];}
 /** Trees now standing in the drawn-only forest, and near models in view range (diagnostics). */
 get counts(){return {close:this.close.count,fill:[...this.tiles.values()].reduce((n,t)=>n+t.parts.reduce((m,p)=>m+p.trees.length,0),0),near:this.nearCount};}
 private nearCount=0;
 /** Whether a tree has its near model now (diagnostics and tests). */
 hasModel(tree:ForestTree):boolean{return this.nearAt.has(tree);}
 private batch(name:string):FarBatch{const mesh=new Mesh(name,this.scene);mesh.parent=this.parent;mesh.material=this.farMaterial;mesh.isPickable=false;mesh.receiveShadows=false;mesh.setEnabled(false);return {mesh,count:0};}
 private install(batch:FarBatch,cards:Cards,staged:boolean):void{
  const {mesh}=batch,engine=this.scene.getEngine();
  batch.sizes=staged?cards.size:undefined;batch.cards=staged?cards:undefined;
  for(const [kind,field,stride] of CARD_FIELDS)mesh.setVerticesBuffer(new VertexBuffer(engine,cards[field],kind,staged,false,stride/4));
  mesh.setIndices(cards.indices);
  this.showCards(batch,cards);
 }
 private showCards({mesh,count}:FarBatch,{box}:Cards):void{
  mesh.subMeshes[0]!.indexCount=count*6;
  // The vertices themselves are at ground level. Include the crowns the vertex shader raises above them.
  const bounds=new BoundingInfo(Vector3.FromArray(box.min),Vector3.FromArray(box.max),mesh.computeWorldMatrix());
  mesh.setBoundingInfo(bounds);mesh.subMeshes[0]!.setBoundingInfo(bounds);
  mesh.setEnabled(true);
 }
 private fill(batch:FarBatch,trees:readonly ForestTree[]):void{
  const {mesh}=batch;batch.count=trees.length;if(!trees.length){mesh.setEnabled(false);return;}
  const first=trees[0]!;mesh.position.set(first.x,first.y,first.z);
  for(const t of trees)this.leaning.delete(t);this.seenFall=-1;
  this.install(batch,farCards(trees,this.look,mesh.position),false);
 }
 /** Parts of a tile are shuffled across the same ground. Keep the small growth jobs but draw their contiguous
  * prefix together. The slot in the tile also remains the slot in the buffer, including for a falling tree. */
 private append(batch:FarBatch,trees:readonly ForestTree[],capacity:number):void{
  if(!trees.length)return;
  const {mesh,cards,count}=batch;
  batch.count+=trees.length;this.seenFall=-1;
  if(!cards){
   const first=trees[0]!;mesh.position.set(first.x,first.y,first.z);
   const storage=cardStorage(capacity);
   writeCards(storage,0,trees,this.look,mesh.position);
   this.install(batch,storage,true);return;
  }
  writeCards(cards,count,trees,this.look,mesh.position);
  for(const [kind,field,stride] of CARD_FIELDS)this.uploadCards(mesh,kind,cards[field],count*stride,batch.count*stride);
  this.showCards(batch,cards);
 }
 /** Keep Babylon's CPU copies for device restoration and tree falls. VertexBuffer.updateDirectly discards
  * that copy on a partial update, so send the just-written slice to the engine's underlying buffer. */
 private uploadCards(mesh:Mesh,kind:string,data:Float32Array,start:number,end:number):void{
  this.scene.getEngine().updateDynamicVertexBuffer(mesh.getVertexBuffer(kind)!.getBuffer()!,data.subarray(start,end),start*4);
 }
 /** A season or quality change retains the already grown prefix and adjusts its allocation to the new level. */
 private rebuild(tile:FillTile):void{
  const batch=tile.parts.at(-1)?.batch;if(!batch?.cards)return;
  const cards=cardStorage(Math.floor(tile.list.length/FILL_STRIDE*this.wantedParts/FILL_PARTS));
  batch.count=0;
  for(const {trees} of tile.parts){
   writeCards(cards,batch.count,trees,this.look,batch.mesh.position);
   for(const t of trees)this.leaning.delete(t);
   batch.count+=trees.length;
  }
  this.seenFall=-1;this.install(batch,cards,true);
 }
 private trim(tile:FillTile,parts:number):void{
  let last=tile.parts[parts-1]?.batch;
  for(const {batch} of tile.parts.splice(parts)){
   if(batch!==last)batch.mesh.dispose();
   last=batch;
  }
 }
 setUp(up:{x:number;y:number;z:number}):void{this.state.lean={x:up.x/up.y,z:up.z/up.y};}
 private fallen=0;
 /** Snow a shower has left on the trees and the grass, 0 to 1. */
 setSnowfall(share:number):void{this.fallen=share;if(this.look!=='christmas')this.state.snowAll=share;}
 /** The planted trees as they are drawn now. */
 get standing():readonly ForestTree[]{return this.plantedTrees;}
 /** The planted trees now drawn (world.ts chooses them by the tree budget), and how far they reach around the camera until the next choice, metres (0: all of them are drawn). */
 setPlanted(trees:readonly ForestTree[],reachM=0):void{this.plantedTrees=trees;this.state.plantedReachM=reachM;this.fill(this.planted,trees);this.at=null;}
 addTile(id:string,list:Float32Array,ground:ForestGround,solid?:SolidLand):void{this.removeTile(id);const tile:FillTile={list,ground,parts:[]};this.tiles.set(id,tile);if(solid)this.close.addTile(id,{forest:list,solid,ground,drawn:()=>Math.floor(Math.floor(list.length/FILL_STRIDE)*tile.parts.length/FILL_PARTS)});}
 removeTile(id:string):void{this.close.removeTile(id);const tile=this.tiles.get(id);if(!tile)return;this.trim(tile,0);this.tiles.delete(id);this.at=null;}
 private get wantedParts():number{return Math.round(FOREST_LEVELS[this.detail]!.fill*FILL_PARTS);}
 /** Makes missing parts of the forest, for a few milliseconds a frame. */
 private growFill():void{
  const parts=this.wantedParts,start=performance.now();let remaining=8;
  for(const [id,tile] of this.tiles)while(tile.parts.length<parts){
   if(!remaining--||performance.now()-start>3)return;
   const n=Math.floor(tile.list.length/FILL_STRIDE),k=tile.parts.length,trees:ForestTree[]=[];for(let i=Math.floor(n*k/FILL_PARTS);i<Math.floor(n*(k+1)/FILL_PARTS);i++)trees.push(fillTree(tile.list,i,tile.ground));
   // Before the first tree there is no anchor. Empty parts remain disabled.
   const prev=tile.parts.at(-1)?.batch,batch=prev?.cards?prev:this.batch(`forest-tile-${id}-${k}`);
   this.append(batch,trees,Math.floor(n*parts/FILL_PARTS));tile.parts.push({trees,batch,bounds:treeBounds(trees)});this.close.redo();if(tile.parts.length===parts||k===0)this.at=null;
  }
 }
 private redress():void{this.fill(this.planted,this.plantedTrees);for(const tile of this.tiles.values())this.rebuild(tile);this.at=null;this.close.redo();}
 setDetail(detail:number):void{
  const next=clamp(Math.round(detail),0,FOREST_LEVELS.length-1),changed=next!==this.detail;this.detail=next;this.loadSheets(next<3);this.verge.setDetail(next);if(!changed)return;
  for(const tile of this.tiles.values()){this.trim(tile,this.wantedParts);this.rebuild(tile);}this.at=null;this.close.redo();
 }
 /** Season, and the place the snow line is taken at. */
 setLook(look:SceneryLook,lon:number,lat?:number):void{
  const changed=look!==this.look;this.look=look;this.lon=lon;this.state.snowAll=look==='christmas'?1:this.fallen;this.state.snowLineM=look==='christmas'?0:snowLineM(look,lon,lat);if(changed){this.verge.setLook(look);this.redress();}
 }
 private nearHalf:boolean|null=null;
 private loadSheets(half:boolean):void{
  if(this.disposed)return;
  // The one step up or down in picture size happens when the new pictures are there; until then the old ones stay.
  const pair=(form:'far'|'near',colour:'farColour'|'nearColour',shape:'farShape'|'nearShape',first:boolean)=>{
   for(const [kind,slot] of [['colour',colour],['shape',shape]] as const){
    const old=this.state[slot],key=`${half?'half-':''}${form}-${kind}` as keyof typeof TREE_FILES;
    const pending=this.pendingSheets.get(slot);
    if(pending&&pending!==old){this.sheets.delete(pending);pending.dispose();}
    this.pendingSheets.delete(slot);
    // A quick switch back can reuse the active sheet. Never install a
    // superseded load, even when the user has selected its size again.
    if(old?.name===key)continue;
    const t:Texture=new Texture(TREE_FILES[key].url,this.scene,false,false,Texture.TRILINEAR_SAMPLINGMODE,()=>{
     if(this.disposed||this.pendingSheets.get(slot)!==t)return;
     this.pendingSheets.delete(slot);
     this.state[slot]=t;
     if(old){this.sheets.delete(old as Texture);old.dispose();}
    });
    t.name=key;t.anisotropicFilteringLevel=4;t.wrapU=t.wrapV=Texture.CLAMP_ADDRESSMODE;
    this.pendingSheets.set(slot,t);this.sheets.add(t);if(first)this.state[slot]=t;
   }
  };
  if(this.half!==half){const first=this.half===null;this.half=half;pair('far','farColour','farShape',first);
   if(first){const shadow=new Texture(TREE_FILES.shadow.url,this.scene,false,false,Texture.TRILINEAR_SAMPLINGMODE);shadow.hasAlpha=true;shadow.wrapU=shadow.wrapV=Texture.CLAMP_ADDRESSMODE;this.shadowMaterial.diffuseTexture=shadow;this.sheets.add(shadow);}
  }
  // Whole trees beside the road are drawn from Medium up: the levels below never fetch their pictures or models.
  if(this.nearHalf===half||this.nearHalf===null&&FOREST_LEVELS[this.detail]!.nearM===0)return;
  const first=this.nearHalf===null;this.nearHalf=half;pair('near','nearColour','nearShape',first);
  if(first)this.nearReady=this.load(TREE_FILES['near-models'].url).then(b=>{if(!this.disposed&&b.byteLength===TREE_FILES['near-models'].bytes){this.bytes=b;this.at=null;}}).catch(()=>undefined);
 }
 /** The model fetch is outside Babylon's texture readiness tracking. */
 nearReady?:Promise<void>;
 /** Babylon's WebGPU vertex pulling compiles separate shaders for 16- and
  * 32-bit indices. A small forest tile cannot warm the close tree buffer.
  * Draw a zero-area quad of each width even when the opening is treeless. */
 rehearseCard(wide:boolean):Mesh{
  const batch=this.batch('forest-card-rehearsal'),cards=cardStorage(1);
  if(wide)cards.indices=new Uint32Array(cards.indices);
  cards.box.min.fill(0);cards.box.max.fill(0);
  batch.count=1;batch.mesh.alwaysSelectAsActiveMesh=true;
  this.install(batch,cards,true);
  return batch.mesh;
 }
 /** Exercise the actual instanced material before starting in open country.
  * A later choice can take ownership of this mesh during loading. */
 rehearseNear(){
  if(!this.bytes||!FOREST_LEVELS[this.detail]!.nearM||this.models.some(m=>m?.mesh.isEnabled()))return;
  const model=this.model(0)!;
  const mesh=model.mesh;
  model.batch=undefined;
  const matrix=Matrix.Translation(0,-1e6,0);
  mesh.thinInstanceSetBuffer('matrix',Float32Array.from(matrix.m),16,false);
  for(const name of ['treeSpot','treeLook','treeTone'])mesh.thinInstanceSetBuffer(name,Float32Array.of(1,.5,10,0),4,false);
  mesh.isVisible=true;mesh.setEnabled(true);
  return ()=>{if(!model.batch&&!mesh.isDisposed())mesh.setEnabled(false);};
 }
 private model(index:number):NearModel|undefined{
  if(!this.bytes)return undefined;const known=this.models[index];if(known)return known;
  const row=TREE_TABLE[index]!,[from,count]=row.vertices,view=new DataView(this.bytes),position=new Float32Array(count*3),normal=new Float32Array(count*3),at=new Float32Array(count*2),part=new Float32Array(count*4);
  let radius2=0,bottom=0,top=0;
  for(let i=0;i<count;i++){
   const o=from+i*24;for(let k=0;k<3;k++){position[i*3+k]=view.getFloat32(o+k*4,true);normal[i*3+k]=view.getInt8(o+12+k)/127;}
   radius2=Math.max(radius2,position[i*3]!**2+position[i*3+2]!**2);
   bottom=Math.min(bottom,position[i*3+1]!);top=Math.max(top,position[i*3+1]!);
   at[i*2]=view.getUint16(o+16,true)/65535;at[i*2+1]=view.getUint16(o+18,true)/65535;part.set([view.getUint8(o+20)/255,view.getUint8(o+21)/255,view.getUint8(o+22)/255,view.getUint8(o+15)/255],i*4);
  }
  const indices=new Uint16Array(this.bytes.slice(row.indices[0],row.indices[0]+row.indices[1]*2)),mesh=new Mesh('forest-near-'+row.key,this.scene),engine=this.scene.getEngine();
  mesh.setVerticesData(VertexBuffer.PositionKind,position,false,3);mesh.setVerticesData(VertexBuffer.NormalKind,normal,false,3);mesh.setVerticesBuffer(new VertexBuffer(engine,at,'treeAt',false,false,2));mesh.setVerticesBuffer(new VertexBuffer(engine,part,'treePart',false,false,4));mesh.setIndices(indices);
  mesh.parent=this.parent;mesh.material=this.nearMaterial;mesh.isPickable=false;mesh.receiveShadows=false;
  // The per-tree cull is stricter than the enclosing box. Never scan the entire stand again to build that box.
  mesh.alwaysSelectAsActiveMesh=true;mesh.doNotSyncBoundingInfo=true;mesh.setEnabled(false);
  const model={mesh,radius:Math.sqrt(radius2),bottom,top};
  mirrorCull.set(mesh,(texture,eye,planes)=>this.reflected(index,model,texture,eye,planes));
  return this.models[index]=model;
 }
 /**
  * Once a frame, before drawing. `eye` and `car` are in scene metres, `origin` is the floating origin (what to add for the
  * route's frame), `clear` thins out trees between an outside camera and the car.
  */
 update(eye:Vector3,origin:{x:number;y:number;z:number},car:{x:number;y:number;z:number},clear:boolean,timeS:number,windy:number,sunward:{x:number;y:number;z:number}):void{
  const s=this.state,level=FOREST_LEVELS[this.detail]!;if(trials.sharp==='a'){
   s.previousTime=s.timeS%3600
   s.previousEyeX=this.eye?this.eye.x-origin.x:eye.x
   s.previousEyeZ=this.eye?this.eye.z-origin.z:eye.z
  }
  // The model file and both texture atlases arrive independently. Do not
  // let the far-card shader give way to models that cannot be drawn yet.
  // Readiness changes must trigger a selection even at a stationary camera.
  const ready=!!(this.bytes&&level.near&&s.nearColour?.isReady()&&s.nearShape?.isReady());
  if(ready!==this.nearAssetsReady){this.nearAssetsReady=ready;this.at=null;}
  s.timeS=timeS;s.windy=windy;s.car.x=car.x;s.car.y=car.y+.6;s.car.z=car.z;s.clear=clear?THINNED:0;
  const x=eye.x+origin.x,z=eye.z+origin.z,azimuth=Math.atan2(sunward.x,sunward.z);
  if(this.close.update(x,z,this.detail,this.look))this.at=null;s.closeReachM=this.close.reachM;
  const eye0=this.eye,goX=eye0?x-eye0.x:0,goZ=eye0?z-eye0.z:0,moved=Math.hypot(goX,goZ);this.eye={x,z};
  const {at}=this,dx=at?x-at.x:0,dz=at?z-at.z:0,on=at?dx*at.goX+dz*at.goZ:0,aside=at?Math.hypot(dx-at.goX*on,dz-at.goZ*on):0;
  if(!at||on>CHOOSE_M||on<-ASIDE_M||aside>ASIDE_M||Math.abs(Math.sin((azimuth-at.azimuth)/2))>.03){
   const going=moved>.02&&moved<STEP_AT_MOST_M*2;this.at={x,z,azimuth,goX:going?goX/moved:0,goZ:going?goZ/moved:0};this.choose(x,z,level,azimuth,sunward.y);
  }
  this.updateFalls();this.growFill();this.verge.update(x,z);
  // Where the crowd around the camera changes, the change-over follows more slowly than the camera goes, so that no tree turns back to its other form
  // while one drives toward it; and never farther out than there are models.
  // Mesh data are installed synchronously; shader preparation may not be.
  // A pending near model must not make an opaque hole in the far cards.
  // Check only a changed or pending selection, not every mesh every frame.
  if(ready&&!this.nearMeshesReady)this.nearMeshesReady=this.models.every(model=>!model?.mesh.isEnabled(false)||model.mesh.isReady()&&model.mesh.subMeshes.every(sub=>this.nearMaterial.isReadyForSubMesh(model.mesh,sub,true)));
  if(!ready||!this.nearMeshesReady){s.nearReachM=0;return;}
  const pace=REACH_PACE*moved+REACH_CREEP_M;s.nearReachM=Math.min(this.reachTo===0?0:this.mostReach,s.nearReachM+clamp(this.reachTo-s.nearReachM,-pace,pace));if(this.reachTo-s.nearReachM>level.nearM*.6)s.nearReachM=this.reachTo;
 }
 private choose(x:number,z:number,level:typeof FOREST_LEVELS[number],azimuth:number,sunY:number):void{
  this.selection++;this.nearMeshesReady=false;
  // `d` is how near a tree can come, by its own measure of far (nearReachOf), before the next choice: whatever can come within reach by then gets its model now.
  const {goX,goZ}=this.at!,ahead=goX||goZ?CHOOSE_M+STEP_AT_MOST_M:0,near:{t:ForestTree;d:number}[]=[],shadow=sunY>.03?level.shadowM:0,within=level.nearM*CHANGE_ENDS,cast=this.casting;cast.count=0;
  const look=(trees:readonly ForestTree[],castM=shadow)=>{for(const t of trees){const dx=t.x-x,dz=t.z-z,d=dx*dx+dz*dz;if(within>0&&d<(within*2+CHOOSE_M*2)**2){const on=clamp(dx*goX+dz*goZ,0,ahead),e=(Math.hypot(dx-goX*on,dz-goZ*on)-ASIDE_M)/nearReachOf(TREE_TABLE[t.model]!.heightM*t.heightM/MODEL_HEIGHT_M);if(e<within)near.push({t,d:e});}if(d<castM*castM&&t.heightM>1.2&&(!this.leaning.has(t)||this.grounded.has(t)))cast.add(t,d,castM);}};
  // A selected tree can already be wholly faded out of the planted-card
  // budget. Like close-tree shadows, stop its shade before that visual edge,
  // retaining enough margin for the camera's next selection.
  const plantedReach=this.state.plantedReachM;
  const plantedShadow=plantedReach>0?Math.min(shadow,plantedReach*PLANTED_WHOLE,Math.max(0,plantedReach-CHOOSE_M-ASIDE_M)):shadow;
  look(this.plantedTrees,plantedShadow);
  // Whole batches out of reach of both lists are left out unread; the order of the rest stays, for the sort's ties.
  const radius=Math.max(shadow,within>0?within*2+CHOOSE_M*2:0);
  for(const tile of this.tiles.values())for(const part of tile.parts)if(withinReach(part.bounds,x,z,radius))look(part.trees);
  look(this.close.standing(),Math.min(shadow,this.close.reachM*CLOSE_WHOLE));
  near.sort((a,b)=>a.d-b.d);
  // The usual number, and for a while the ones beyond it that stand as models now.
  let held=0;while(held<near.length&&near[held]!.d<this.state.nearReachM*CHANGE_ENDS)held++;
  const usual=this.nearAssetsReady?level.near:0,chosen=near.slice(0,Math.max(usual,Math.min(held,Math.floor(usual*NEAR_SPARE)))),upTo=(n:number)=>near.length>n?Math.max(1,Math.min(level.nearM,near[n]!.d/CHANGE_ENDS)):level.nearM;
  this.reachTo=usual?upTo(usual):0;this.mostReach=usual?upTo(chosen.length):0;this.nearCount=chosen.length;this.nearAt.clear();this.tilted.clear();this.seenFall=-1;
  const groups=new Map<number,ForestTree[]>();for(const {t} of chosen){const g=groups.get(t.model);if(g)g.push(t);else groups.set(t.model,[t]);}
  for(const [index,model] of this.models.entries())if(model&&!groups.has(index))model.mesh.setEnabled(false);
  for(const [index,trees] of groups){
   const model=this.model(index);if(!model)continue;
   const row=TREE_TABLE[index]!,n=trees.length,previous=model.batch?.data;
   const data=previous&&previous[0]![1].length>=n*16?previous:treeBuffers(n);
   const matrix=data[0]![1],spot=data[1]![1],dress=data[2]![1],tone=data[3]![1];
   for(let i=0;i<n;i++){
    const t=trees[i]!;
    const scale=t.heightM/MODEL_HEIGHT_M,w=scale*t.widthScale,turn=t.own*91.7,c=Math.cos(turn),q=Math.sin(turn),wear=treeDress(t.species,this.look,t.own,t.aboveSeaM,t.lon,t.lat),bare=wear.bare&&row.bareBough!==null;
    // Overwrite every component, including those tilted by a previous fall.
    const m=i*16,o=i*4;
    matrix[m]=matrix[m+10]=c*w;matrix[m+2]=-q*w;matrix[m+8]=q*w;matrix[m+5]=scale;
    matrix[m+1]=matrix[m+3]=matrix[m+4]=matrix[m+6]=matrix[m+7]=matrix[m+9]=matrix[m+11]=0;
    matrix[m+12]=t.x;matrix[m+13]=t.y-.05;matrix[m+14]=t.z;matrix[m+15]=1;
    spot[o]=bare?row.bareBough!:row.bough;spot[o+1]=t.own;spot[o+2]=row.heightM*scale;spot[o+3]=this.close.has(t)?1:0;
    dress.set(wear.look,o);tone.set(ownTone(t),o);this.nearAt.set(t,i);
   }
   const {mesh}=model;this.matrices[index]=matrix;
   model.batch={trees,data};
   sendTrees(mesh,data,n,data!==previous);
   mesh.isVisible=true;mesh.setEnabled(true);
  }
  this.castShadows(level.shadows,azimuth);
 }
 private shadowCards?:{room:number;position:Float32Array;uv:Float32Array};
 private readonly casting=new Casters();
 private castShadows(most:number,azimuth:number):void{
  // Where more stand here than cast, the last of them end nearer than the reach: their shade comes in before that edge, not at once behind it.
  const cast=this.casting,edge=Math.sqrt(cast.keep(most));
  const mesh=this.shadowMesh,n=cast.count,{x:lx,z:lz}=this.state.lean;mesh.setEnabled(n>0);if(!n)return;
  // Four cascades use the same silhouette mesh. Keep its geometry and draw commands across selections; where it has to grow, let it double, so that a drive into a wood makes new buffers a few times and not at every step.
  const previous=this.shadowCards,room=Math.min(most,2**Math.ceil(Math.log2(n)));
  const cards=previous&&previous.room>=n&&previous.room<=most?previous:
   (this.shadowCards={room,position:new Float32Array(room*12),uv:new Float32Array(room*8)});
  const {position,uv}=cards,{shadowColumns,shadowRows,species}=TREE_SHEET,rx=Math.cos(azimuth),rz=-Math.sin(azimuth),a=cast.trees[0]!;
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<n;i++){
   const t=cast.trees[i]!;
   // The shade of a tree at the end of its reach grows in, narrow at first, instead of jumping up.
   const coverage=casterCoverage(Math.sqrt(cast.distances[i]!),Math.min(cast.reaches[i]!,edge));
   const row=TREE_TABLE[t.model]!,scale=t.heightM/MODEL_HEIGHT_M,bare=row.bare!==null&&this.look!=='summer'&&treeDress(t.species,this.look,t.own,t.aboveSeaM,t.lon,t.lat).bare,tile=bare?species+row.bare!:t.model,column=tile%shadowColumns,line=Math.floor(tile/shadowColumns),half=row.widthM*scale*t.widthScale*coverage/2,high=row.heightM*scale;
   const x=t.x-a.x,y=t.y-a.y-.1*scale,z=t.z-a.z;
   const lying=this.grounded.get(t);
   if(lying){
    // A fallen silhouette runs along the trunk on its slope. Its width is
    // perpendicular to the trunk, even with the sun directly overhead.
    const sin=Math.sin(lying.angle),wx=lying.dz*half,wz=-lying.dx*half;
    const base=y+2*half*LYING_RISE*sin,top=base+high*Math.cos(lying.angle);
    const tx=x+lying.dx*high*sin,tz=z+lying.dz*high*sin;
    position.set([x-wx,base,z-wz,x+wx,base,z+wz,tx+wx,top,tz+wz,tx-wx,top,tz-wz],i*12);
    for(let j=0;j<3;j++)for(let k=i*12+j;k<i*12+12;k+=3){
     min[j]=Math.min(min[j]!,position[k]!);max[j]=Math.max(max[j]!,position[k]!);
    }
   }else{
    const p=i*12,ax=x-rx*half,bx=x+rx*half,az=z-rz*half,bz=z+rz*half;
    position[p]=ax;position[p+1]=y;position[p+2]=az;
    position[p+3]=bx;position[p+4]=y;position[p+5]=bz;
    position[p+6]=bx+lx*high;position[p+7]=y+high;position[p+8]=bz+lz*high;
    position[p+9]=ax+lx*high;position[p+10]=y+high;position[p+11]=az+lz*high;
   }
   const j=i*8;
   uv[j]=uv[j+6]=column/shadowColumns;uv[j+2]=uv[j+4]=(column+1)/shadowColumns;
   uv[j+1]=uv[j+3]=(line+1)/shadowRows;uv[j+5]=uv[j+7]=line/shadowRows;
   min[0]=Math.min(min[0]!,x-half);min[1]=Math.min(min[1]!,y);min[2]=Math.min(min[2]!,z-half);max[0]=Math.max(max[0]!,x+half);max[1]=Math.max(max[1]!,y+high);max[2]=Math.max(max[2]!,z+half);
  }
  mesh.position.set(a.x,a.y,a.z);
  if(previous!==cards){
   mesh.setVerticesData(VertexBuffer.PositionKind,position,true,3);mesh.setVerticesData(VertexBuffer.UVKind,uv,true,2);
   mesh.setIndices(quadIndices(cards.room));
  }else{
   this.uploadCards(mesh,VertexBuffer.PositionKind,position,0,n*12);
   this.uploadCards(mesh,VertexBuffer.UVKind,uv,0,n*8);
  }
  mesh.subMeshes[0]!.indexCount=n*6;
  const bounds=new BoundingInfo(Vector3.FromArray(min),Vector3.FromArray(max),mesh.computeWorldMatrix());
  mesh.setBoundingInfo(bounds);mesh.subMeshes[0]!.setBoundingInfo(bounds);
 }
 dispose():void{
  this.scene.onBeforeRenderObservable.removeCallback(this.beforeDraw);
  for(const view of this.mirrors.values())view.dispose();
  this.disposed=true;this.verge.dispose();this.close.dispose();for(const id of [...this.tiles.keys()])this.removeTile(id);this.planted.mesh.dispose();this.shadowMesh.dispose();for(const m of this.models)m?.mesh.dispose();
  for(const t of this.sheets)t.dispose();for(const m of this.materials)m.dispose();this.sheets.clear();this.pendingSheets.clear();
 }
}
