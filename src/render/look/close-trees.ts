/**
 * The solid trees around the camera that are not drawn otherwise: those a lighter graphics level leaves out of the forest,
 * and those that stand in the place of a picture of several trees (src/world/land-scatter.ts). Every tree that can stop
 * the car (src/world/solid-land.ts) is seen this way at every level.
 *
 * All in one draw. Each tree keeps its place in the buffers while it is near, so moving on writes only the few that come
 * and go. Each comes in at a distance of its own at the edge of their reach (forest-shaders.ts).
 */
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import type {Material} from '@babylonjs/core/Materials/material';
import type {Scene} from '@babylonjs/core/scene';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {itemsAround,TREE_STRIDE,type SolidLand} from '../../world/solid-land';
import type {SceneryLook} from '../scenery-look';
import {CLOSE_WHOLE,CLOSE_TREES_M} from './close-reach';
import {leanCard,type Fall} from '../../world/tree-fall';
import {drawnHeight,farCards,fillTree,type ForestGround,type ForestTree} from './forest';

/** The same step as the near models are chosen by (forest.ts), so both look round in the same frame. */
const STEP_M=10,TILE=2**24,FIRST=256,ANCHOR_M=1500;
export interface CloseTile {readonly forest:Float32Array;readonly solid:SolidLand;readonly ground:ForestGround;/** How many trees of the forest are drawn already, from the front of its list. */drawn():number}
interface Entry {readonly slot:number;readonly tree:ForestTree}
const KINDS=[[VertexBuffer.PositionKind,3],['treeSize',4],['treeLook',4],['treeTone',4]] as const;

export class CloseTrees {
 private readonly tiles=new Map<string,{number:number;tile:CloseTile}>();private readonly trees=new Map<number,Entry>();private readonly free:number[]=[];
 private readonly wanted=new Set<number>();private known:Set<ForestTree>|null=null;
 private mesh:Mesh|null=null;private room=0;private data:Float32Array[]=[];private anchor={x:0,y:0,z:0};
 private at:{x:number;z:number}|null=null;private detail=-1;private look:SceneryLook|null=null;private next=0;private reach=0;
 constructor(private readonly scene:Scene,private readonly parent:TransformNode,private readonly material:Material){}
 get reachM():number{return this.reach;}
 get count():number{return this.trees.size;}
 addTile(id:string,tile:CloseTile):void{this.removeTile(id);this.tiles.set(id,{number:this.next++,tile});this.at=null;}
 removeTile(id:string):void{if(this.tiles.delete(id))this.at=null;}
 /** What is drawn otherwise has changed. */
 redo():void{this.at=null;}
 standing():ForestTree[]{return [...this.trees.values()].map(e=>e.tree);}
 has(tree:ForestTree):boolean{return (this.known??=new Set(this.standing())).has(tree);}
 /** Once a frame, with the camera's place in the route's frame. True where other trees stand here now. */
 update(x:number,z:number,detail:number,look:SceneryLook):boolean{
  const all=detail!==this.detail||look!==this.look;if(!all&&this.at&&Math.hypot(x-this.at.x,z-this.at.z)<=STEP_M)return false;
  this.at={x,z};this.detail=detail;this.look=look;const full=CLOSE_TREES_M[detail]??0;this.reach=full/CLOSE_WHOLE;
  // Whatever comes within reach before the next look is there already, folded away.
  const reach=this.reach+STEP_M,{wanted}=this,numbers=new Map<number,CloseTile>();wanted.clear();
  for(const {number,tile} of this.tiles.values()){
   const {forest,solid}=tile,own=Math.floor(forest.length/TREE_STRIDE),drawn=tile.drawn();
   itemsAround(solid.treeCells,x,z,reach,i=>{
    if(i<drawn)return;const list=i<own?forest:solid.close,at=(i<own?i:i-own)*TREE_STRIDE,dx=list[at]!-x,dz=list[at+2]!-z;if(dx*dx+dz*dz<reach*reach){wanted.add(number*TILE+i);numbers.set(number,tile);}
   });
  }
  let changed=false;
  if(all||this.mesh&&Math.hypot(x-this.anchor.x,z-this.anchor.z)>ANCHOR_M){for(const {slot} of this.trees.values()){this.clear(slot);this.free.push(slot);}this.trees.clear();changed=true;}
  for(const [key,{slot}] of this.trees)if(!wanted.has(key)){this.clear(slot);this.free.push(slot);this.trees.delete(key);changed=true;}
  if(!this.trees.size&&wanted.size)this.anchor={x,y:0,z};
  for(const key of wanted){
   if(this.trees.has(key))continue;
   const {forest,solid,ground}=numbers.get(Math.floor(key/TILE))!,i=key%TILE,own=Math.floor(forest.length/TREE_STRIDE),tree=i<own?fillTree(forest,i,ground):fillTree(solid.close,i-own,ground);
   if(!this.trees.size)this.anchor.y=tree.y;const slot=this.free.pop()??this.trees.size;this.grow(slot+1);this.write(slot,tree,look);this.trees.set(key,{slot,tree});changed=true;
  }
  if(!changed)return false;
  this.known=null;this.upload();return true;
 }
 /** The tree with a number in a tile's list, while it is drawn here. */
 treeAt(list:Float32Array,i:number):ForestTree|undefined{
  for(const {number,tile} of this.tiles.values()){const at=tile.forest===list?i:tile.solid.close===list?i+Math.floor(tile.forest.length/TREE_STRIDE):-1;if(at>=0)return this.trees.get(number*TILE+at)?.tree;}
  return undefined;
 }
 private leans=false;
 /** Lets the picture of one of these trees fall; `leant` shows it. */
 lean(tree:ForestTree,fall:Fall|undefined):void{for(const e of this.trees.values())if(e.tree===tree){leanCard(this.data[1]!,e.slot,drawnHeight(tree),fall);this.leans=true;return;}}
 leant():void{if(this.leans)this.mesh?.updateVerticesData('treeSize',this.data[1]!);this.leans=false;}
 private clear(slot:number):void{this.data[1]!.fill(0,slot*16,slot*16+16);}
 private write(slot:number,tree:ForestTree,look:SceneryLook):void{
  const {position,size,dress,tone}=farCards([tree],look,this.anchor);
  // A width below nothing tells the shader that this tree comes in with its distance; how far off, the material knows.
  for(let c=0;c<4;c++)size[c*4]=-size[c*4]!;
  this.data[0]!.set(position,slot*12);this.data[1]!.set(size,slot*16);this.data[2]!.set(dress,slot*16);this.data[3]!.set(tone,slot*16);
 }
 private grow(slots:number):void{
  if(slots<=this.room)return;const room=Math.max(FIRST,this.room*2);
  this.data=KINDS.map(([,n],k)=>{const next=new Float32Array(room*4*n);if(this.data[k])next.set(this.data[k]);return next;});
  this.room=room;this.mesh?.dispose();this.mesh=null;
 }
 private upload():void{
  if(!this.room)return;let {mesh}=this;
  if(!mesh){
   mesh=this.mesh=new Mesh('forest-close',this.scene);mesh.parent=this.parent;mesh.material=this.material;mesh.isPickable=false;mesh.receiveShadows=false;mesh.alwaysSelectAsActiveMesh=true;
   const engine=this.scene.getEngine(),indices=new Uint32Array(this.room*6);for(let i=0;i<this.room;i++)indices.set([i*4,i*4+1,i*4+2,i*4,i*4+2,i*4+3],i*6);
   KINDS.forEach(([kind,n],k)=>mesh!.setVerticesBuffer(new VertexBuffer(engine,this.data[k]!,kind,true,false,n)));mesh.setIndices(indices);
  }else KINDS.forEach(([kind],k)=>mesh!.updateVerticesData(kind,this.data[k]!));
  // Slots are stable and may have holes. Draw only through the highest live
  // slot (not the whole doubled capacity, and not simply the active count).
  let end=0;for(const {slot} of this.trees.values())end=Math.max(end,slot+1);
  mesh.subMeshes[0]!.indexCount=end*6;
  mesh.position.set(this.anchor.x,this.anchor.y,this.anchor.z);mesh.setEnabled(this.trees.size>0);
 }
 dispose():void{this.mesh?.dispose();this.mesh=null;this.tiles.clear();this.trees.clear();}
}
