import {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {THIN_LINE_U} from '../world/thin-members';

/** Source/collision surfaces use mathematical upward winding. Babylon's default
 * left-handed renderer requires the opposite order. Never mutate collision data. */
export function visualIndices(source: ArrayLike<number>): number[] {
 const result:number[]=[];
 for(let i=0;i<source.length;i+=3)result.push(source[i]!,source[i+2]!,source[i+1]!);
 return result;
}
export interface RenderPartition {skyBaked?:boolean;sourceVertices?:number[];key:string;positions:number[]|Float32Array;indices:number[]|Uint16Array|Uint32Array;normals:number[]|Float32Array;uvs:number[]|Float32Array;colors:number[]|Float32Array;
 /** Ground only: where each vertex lies on the ground map (src/world/land-place.ts). */
 land?:Float32Array;}
export interface PartitionLists {sourceVertices?:number[];key:string;positions:number[];indices:number[];normals:number[];uvs:number[];colors:number[];}
export const SURFACE_PARTITION_METRES=600;
/** Render partitions with this in front of their key hold thin members only. */
export const THIN_PARTITION='thin:';
/** Native raster rows and route rows can run in opposite directions. Heightfield
 * faces must be oriented from their coordinates, not from an assumed row order. */
export function upwardVisualIndices(positions:ArrayLike<number>,source:ArrayLike<number>):number[] {
 const result:number[]=[];
 for(let i=0;i<source.length;i+=3){const a=source[i]!,b=source[i+1]!,c=source[i+2]!,ax=positions[a*3]!,az=positions[a*3+2]!;
  const mathematicalY=(positions[b*3+2]!-az)*(positions[c*3]!-ax)-(positions[b*3]!-ax)*(positions[c*3+2]!-az);
  result.push(a,mathematicalY>0?c:b,mathematicalY>0?b:c);
 }
 return result;
}
/** How often the light on the ground is evened out, and how alike two corners must face for one to take from the other (cosines): a cliff keeps its edge. */
const SOFT_STEPS=5,SOFT_FROM=.6,SOFT_FULL=.86;
/**
 * The ground is a grid of flat pieces, 4 m near the road and 32 m on the slopes, and the land's survey and the cut beside the road
 * leave straight creases in it hundreds of metres long. In a low sun a slope of 25 degrees and one of 28 are light and dark green
 * with a ruled line between (km 300). Real slopes bend by degrees: each corner takes some of the way its neighbours face, so the
 * light changes over a few cells. Only the light: the shape, and what cars drive on, stay as they are.
 */
function soften(sums:Float64Array,weld:Int32Array,indices:readonly number[]):void {
 // The sides of all triangles, so a side between two of them counts twice.
 const n=weld.length,edges=new Int32Array(indices.length*2);
 for(let i=0,e=0;i<indices.length;i+=3)for(let k=0;k<3;k++){edges[e++]=weld[indices[i+k]!]!*3;edges[e++]=weld[indices[i+(k+1)%3]!]!*3;}
 let at=new Float64Array(sums.length);for(let v=0;v<n;v++){const o=v*3,l=Math.hypot(sums[o]!,sums[o+1]!,sums[o+2]!);if(l>1e-12)for(let k=0;k<3;k++)at[o+k]=sums[o+k]!/l;}
 for(let step=0;step<SOFT_STEPS;step++){
  const next=at.map(value=>value*3);
  for(let e=0;e<edges.length;e+=2){
   const p=edges[e]!,q=edges[e+1]!,alike=at[p]!*at[q]!+at[p+1]!*at[q+1]!+at[p+2]!*at[q+2]!;if(p===q||alike<=SOFT_FROM)continue;
   const share=Math.min(1,(alike-SOFT_FROM)/(SOFT_FULL-SOFT_FROM));for(let k=0;k<3;k++){next[p+k]!+=at[q+k]!*share;next[q+k]!+=at[p+k]!*share;}
  }
  for(let o=0;o<next.length;o+=3){const l=Math.hypot(next[o]!,next[o+1]!,next[o+2]!);if(l>1e-12)for(let k=0;k<3;k++)next[o+k]!/=l;}
  at=next;
 }
 sums.set(at);
}
/** Area-weighted normals weld coincident render vertices only. Adaptive cells
 * duplicate boundary vertices; calculating normals by index leaves hard stripes.
 * Neither the source geometry nor the collider positions/indices are welded. */
export function smoothSurfaceNormals(positions:ArrayLike<number>,indices:readonly number[],soft=false):number[] {
 const weld=coincidentVertices(positions),sums=new Float64Array(positions.length);
 for(let i=0;i<indices.length;i+=3){const a=indices[i]!,b=indices[i+1]!,c=indices[i+2]!,ai=a*3,bi=b*3,ci=c*3;
  const ux=positions[bi]!-positions[ai]!,uy=positions[bi+1]!-positions[ai+1]!,uz=positions[bi+2]!-positions[ai+2]!,vx=positions[ci]!-positions[ai]!,vy=positions[ci+1]!-positions[ai+1]!,vz=positions[ci+2]!-positions[ai+2]!;
  const nx=uz*vy-uy*vz,ny=ux*vz-uz*vx,nz=uy*vx-ux*vy;
  for(let k=0;k<3;k++){const at=weld[indices[i+k]!]!*3;sums[at]+=nx;sums[at+1]+=ny;sums[at+2]+=nz;}
 }
 if(soft)soften(sums,weld,indices);
 const normals=new Array<number>(positions.length);
 for(let v=0;v<weld.length;v++){
  const at=weld[v]!*3,x=sums[at]!,y=sums[at+1]!,z=sums[at+2]!,length=Math.hypot(x,y,z),flat=!(length>1e-12);
  normals[v*3]=flat?0:x/length;normals[v*3+1]=flat?1:y/length;normals[v*3+2]=flat?0:z/length;
 }
 return normals;
}
/** The same buffers as typed arrays: handed over without a copy, and uploaded without a conversion. */
export function packPartition(part:RenderPartition):RenderPartition {
 return {sourceVertices:part.sourceVertices,key:part.key,positions:Float32Array.from(part.positions),normals:Float32Array.from(part.normals),uvs:Float32Array.from(part.uvs),
  colors:Float32Array.from(part.colors),indices:part.positions.length/3<=65_535?Uint16Array.from(part.indices):Uint32Array.from(part.indices)};
}
/** For every vertex, the first one at the same place (to 0.01 mm). An open-addressed table of whole numbers: text keys took most of a tile's drawing preparation. */
function coincidentVertices(positions:ArrayLike<number>):Int32Array {
 const count=Math.floor(positions.length/3),size=1<<Math.max(4,Math.ceil(Math.log2(count*2+1))),table=new Int32Array(size).fill(-1),grid=new Float64Array(count*3),first=new Int32Array(count);
 for(let i=0;i<grid.length;i++)grid[i]=Math.round(positions[i]!*1e5);
 for(let v=0;v<count;v++){
  const x=grid[v*3]!,y=grid[v*3+1]!,z=grid[v*3+2]!;
  let slot=(Math.imul(x|0,73856093)^Math.imul(y|0,19349663)^Math.imul(z|0,83492791));slot=(slot^slot>>>15)&size-1;
  for(;;){
   const other=table[slot]!;
   if(other<0){table[slot]=v;first[v]=v;break;}
   if(grid[other*3]===x&&grid[other*3+1]===y&&grid[other*3+2]===z){first[v]=other;break;}
   slot=slot+1&size-1;
  }
 }
 return first;
}
/** Preserve every source triangle and its globally computed smooth normals while
 * giving the renderer small spatial bounds that it can actually cull. */
export function partitionSurface(positions:ArrayLike<number>,sourceIndices:ArrayLike<number>,uvs:ArrayLike<number>,colors:readonly number[],sizeM=SURFACE_PARTITION_METRES,normals?:readonly number[],soft=false):PartitionLists[] {
 if(!Number.isFinite(sizeM)||sizeM<=0)throw new Error('Invalid render partition size');
 const indices=upwardVisualIndices(positions,sourceIndices);
 return groupPartitions(positions,indices,normals??smoothSurfaceNormals(positions,indices,soft),uvs,colors,sizeM,false);
}
/** Normals of a whole ground surface, for drawing it in parts by ground cover: with normals of its own each part met the next along a crease. */
export function groundNormals(positions:ArrayLike<number>,sourceIndices:ArrayLike<number>):number[] {return smoothSurfaceNormals(positions,upwardVisualIndices(positions,sourceIndices),true);}
/** Per-vertex normals summed over the triangles that use each vertex index only (no welding by
 * position), for the renderer's facing: a face with its own vertices stays flat, and the two
 * windings of a double-sided face keep opposite normals instead of cancelling. */
export function flatSurfaceNormals(positions:ArrayLike<number>,indices:readonly number[]):number[] {
 const normals=new Array<number>(positions.length).fill(0);
 for(let i=0;i<indices.length;i+=3){const ai=indices[i]!*3,bi=indices[i+1]!*3,ci=indices[i+2]!*3;
  const ux=positions[bi]!-positions[ai]!,uy=positions[bi+1]!-positions[ai+1]!,uz=positions[bi+2]!-positions[ai+2]!,vx=positions[ci]!-positions[ai]!,vy=positions[ci+1]!-positions[ai+1]!,vz=positions[ci+2]!-positions[ai+2]!;
  const nx=uz*vy-uy*vz,ny=ux*vz-uz*vx,nz=uy*vx-ux*vy;
  for(const v of [ai,bi,ci]){normals[v]+=nx;normals[v+1]+=ny;normals[v+2]+=nz;}
 }
 for(let v=0;v<normals.length;v+=3){
  const length=Math.hypot(normals[v]!,normals[v+1]!,normals[v+2]!);
  if(length>1e-12){normals[v]/=length;normals[v+1]/=length;normals[v+2]/=length;}else{normals[v]=0;normals[v+1]=1;normals[v+2]=0;}
 }
 return normals;
}
/** Solid structures (bridge decks, piers and abutments, barriers, rails, tunnel linings) are
 * authored with outward faces, most with both windings. A heightfield partition would turn
 * every face up, so a deck's underside (and a tunnel's crown) could not be seen from below.
 * Keep the authored facing instead (reversed for Babylon, as visualIndices) with flat normals. */
export function partitionSolidSurface(positions:ArrayLike<number>,sourceIndices:ArrayLike<number>,uvs:ArrayLike<number>,colors:readonly number[],sizeM=SURFACE_PARTITION_METRES,thin=false,track=false):PartitionLists[] {
 if(!Number.isFinite(sizeM)||sizeM<=0)throw new Error('Invalid render partition size');
 const indices=visualIndices(sourceIndices);
 return groupPartitions(positions,indices,flatSurfaceNormals(positions,indices),uvs,colors,sizeM,thin,track);
}
/** Streamed surface kinds (src/render/world.ts) that are solid structures rather than ground. */
export const SOLID_SURFACE_KINDS:ReadonlySet<string>=new Set(['barrier','rail','structure','sign','sign-metal']);
/** Only steel has thin members: gravel counts its texture in ground metres, which are just as far below nought in the west of a section.
 * Render partitions of a streamed surface of this kind: ground faces up, structures keep their faces. */
export function partitionStreamedSurface(kind:string,positions:ArrayLike<number>,sourceIndices:ArrayLike<number>,uvs:ArrayLike<number>,colors:readonly number[]=[],normals?:readonly number[]):PartitionLists[] {
 if(!SOLID_SURFACE_KINDS.has(kind))return partitionSurface(positions,sourceIndices,uvs,colors,undefined,normals,kind==='terrain');
 if(kind!=='structure'&&kind!=='rail')return partitionSolidSurface(positions,sourceIndices,uvs,colors,undefined,false,kind==='sign-metal');
 const indices=visualIndices(sourceIndices);
 return groupPartitions(positions,indices,flatSurfaceNormals(positions,indices),uvs,colors,SURFACE_PARTITION_METRES,kind==='rail',false,true);
}

/** A bridge often crosses the local grid origin. Its small pieces can then
 * require four draws even when they all fit inside one culling cell. Limit
 * both the final bounds and the work submitted behind the camera. */
function batchStructureParts(parts:PartitionLists[]):PartitionLists[] {
 if(parts.length<2)return parts;
 const batches:{part:PartitionLists;thin:boolean;x0:number;x1:number;z0:number;z1:number}[]=[];
 for(const part of parts){
  const thin=part.key.startsWith(THIN_PARTITION);
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for(let i=0;i<part.positions.length;i+=3){
   const x=part.positions[i]!,z=part.positions[i+2]!;
   x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);
  }
  const group=batches.find(b=>b.thin===thin && b.part.indices.length+part.indices.length<=4096*3
   && Math.max(x1,b.x1)-Math.min(x0,b.x0)<=SURFACE_PARTITION_METRES
   && Math.max(z1,b.z1)-Math.min(z0,b.z0)<=SURFACE_PARTITION_METRES);
  if(!group){batches.push({part,thin,x0,x1,z0,z1});continue;}
  group.x0=Math.min(x0,group.x0);group.x1=Math.max(x1,group.x1);
  group.z0=Math.min(z0,group.z0);group.z1=Math.max(z1,group.z1);
  appendPartition(group.part,part);
 }
 return batches.map(b=>b.part);
}
function appendPartition(into:PartitionLists,part:PartitionLists):void {
 const first=into.positions.length/3;
 for(const list of ['positions','normals','uvs','colors'] as const)for(const value of part[list])into[list].push(value);
 if(part.sourceVertices)for(const v of part.sourceVertices)into.sourceVertices!.push(v);
 for(const index of part.indices)into.indices.push(index+first);
}
function groupPartitions(positions:ArrayLike<number>,indices:readonly number[],normals:readonly number[],uvs:ArrayLike<number>,colors:readonly number[],sizeM:number,thin=false,track=false,structure=false):PartitionLists[] {
 const groups=new Map<string,{mesh:PartitionLists;vertices:Map<number,number>}>();
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i]!,b=indices[i+1]!,c=indices[i+2]!;
  const x=(positions[a*3]!+positions[b*3]!+positions[c*3]!)/3,z=(positions[a*3+2]!+positions[b*3+2]!+positions[c*3+2]!)/3;
  const key=`${thin&&uvs[a*2]!<THIN_LINE_U?THIN_PARTITION:''}${Math.floor(x/sizeM)},${Math.floor(z/sizeM)}`;
  let group=groups.get(key);if(!group){group={mesh:{key,positions:[],indices:[],normals:[],uvs:[],colors:[]},vertices:new Map()};groups.set(key,group);}
  for(const vertex of [a,b,c]){
   let local=group.vertices.get(vertex);
   if(local===undefined){local=group.vertices.size;group.vertices.set(vertex,local);
    if(track)(group.mesh.sourceVertices??=[]).push(vertex);
    for(let j=0;j<3;j++){group.mesh.positions.push(positions[vertex*3+j]!);group.mesh.normals.push(normals[vertex*3+j]!);}
    for(let j=0;j<2;j++)group.mesh.uvs.push(uvs[vertex*2+j]!);
    if(colors.length)for(let j=0;j<4;j++)group.mesh.colors.push(colors[vertex*4+j]!);
   }
   group.mesh.indices.push(local);
  }
 }
 const parts=[...groups.values()].map(group=>group.mesh);
 return structure?batchStructureParts(parts):joinSmallPartitions(parts);
}
/** A part of fewer triangles than this costs more to send as a draw of its own than it saves by being left out when out of sight. */
export const SMALL_PARTITION_TRIANGLES=700;
/**
 * Joins the small parts of a surface with the small ones beside them: a square of four cells becomes one part, then
 * four of those. A tile's ground is split by cell and by cover, and most of the 300 pieces of three mountain tiles
 * held a few dozen triangles: 200 draws a frame for less than one percent of the picture. Parts big enough to be
 * worth leaving out when they are behind the camera stay as they are.
 */
function joinSmallPartitions(parts:PartitionLists[]):PartitionLists[] {
 const place=({key}:PartitionLists,step:number)=>{const thin=key.startsWith(THIN_PARTITION)?THIN_PARTITION:'';return thin+key.slice(thin.length).split(',').map(at=>Math.floor(Number(at)/step)).join(',');};
 for(const step of [2,4]){
  const kept:PartitionLists[]=[],small=new Map<string,PartitionLists>();
  for(const part of parts){
   if(part.indices.length/3>=SMALL_PARTITION_TRIANGLES){kept.push(part);continue;}
   const at=place(part,step),into=small.get(at);if(!into){small.set(at,part);kept.push(part);continue;}
   appendPartition(into,part);
   if(into.indices.length/3>=SMALL_PARTITION_TRIANGLES)small.delete(at);
  }
  parts=kept;
 }
 return parts;
}

/** Batch material-compatible geometry inside a rig node. Wheels keep their own
 * steer/spin nodes and all vertices retain the exact original world transform. */
/** Where the vertices of a batched part are now. */
export interface BatchedPart {readonly mesh:Mesh;readonly start:number;readonly count:number}
/** Joins the parts that share a parent and a material. Tells where each of `asked` went. */
export function batchRigMeshes(meshes:Mesh[],protectedMeshes:ReadonlySet<Mesh>=new Set(),asked:readonly Mesh[]=[]):Map<Mesh,BatchedPart> {
 const places=new Map<Mesh,BatchedPart>();
 const groups=new Map<string,Mesh[]>();
 for(const mesh of meshes){
  if(protectedMeshes.has(mesh)||!mesh.parent||!mesh.material)continue;
  const key=`${mesh.parent.uniqueId}:${mesh.material.uniqueId}`;
  const group=groups.get(key)??[];group.push(mesh);groups.set(key,group);
 }
 const removed=new Set<Mesh>(),added:Mesh[]=[];
 for(const group of groups.values()){
  if(group.length<2)continue;
  const parent=group[0]!.parent as TransformNode,material=group[0]!.material;
  parent.computeWorldMatrix(true);const inverse=parent.getWorldMatrix().clone().invert();
  let start=0;const spans=group.map(mesh=>{const count=mesh.getTotalVertices(),span={start,count};start+=count;return span;});
  const merged=Mesh.MergeMeshes(group,true,true,undefined,false,false);
  if(!merged)throw new Error('Could not batch authored rig geometry');
  merged.name=`batched-${parent.name}-${material!.name}`;
  merged.bakeTransformIntoVertices(inverse);merged.parent=parent;merged.material=material;merged.receiveShadows=true;
  group.forEach((mesh,i)=>{removed.add(mesh);if(asked.includes(mesh))places.set(mesh,{mesh:merged,...spans[i]!});});added.push(merged);
 }
 const retained=meshes.filter(mesh=>!removed.has(mesh));meshes.splice(0,meshes.length,...retained,...added);
 return places;
}
