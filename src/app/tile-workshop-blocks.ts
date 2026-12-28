import {partitionSurface,type PartitionLists} from '../render/mesh-geometry';
import {thinGround} from '../world/ground-thinning';
export function visualBlocks(p:Float32Array,indices:ArrayLike<number>,uvs:readonly number[],normals?:readonly number[]){
 const parts=partitionSurface(p,indices,uvs,[],128,normals,true);
 if(parts.length>256||parts.reduce((s,b)=>s+b.positions.length,0)>1.15*p.length)return;
 for(const part of parts)reduceBlock(part);
 return parts;
}
function reduceBlock(part:PartitionLists){
 const p=part.positions;
 let nearest=Infinity;
 for(let i=0;i<p.length;i+=3)nearest=Math.min(nearest,Math.hypot(p[i],p[i+2]));
 if(nearest<256||part.indices.length<90)return;
 // thinGround expects mathematical winding. Never collapse block boundaries.
 const faces=part.indices.slice();
 for(let i=0;i<faces.length;i+=3)[faces[i],faces[i+2]]=[faces[i+2],faces[i]];
 const thin=thinGround(p,faces,new Uint8Array(faces.length/3),()=>nearest<512?.025:.08);
 const remap=(a:number[],size:number)=>a.length?Array.from(thin.points).flatMap(i=>a.slice(i*size,i*size+size)):[];
 part.positions=remap(p,3);part.normals=remap(part.normals,3);
 part.uvs=remap(part.uvs,2);part.colors=remap(part.colors,4);
 if(part.sourceVertices)part.sourceVertices=remap(part.sourceVertices,1);
 part.indices=Array.from(thin.indices);
 for(let i=0;i<part.indices.length;i+=3)[part.indices[i],part.indices[i+2]]=[part.indices[i+2],part.indices[i]];
}
