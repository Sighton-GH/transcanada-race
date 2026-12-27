import type {RenderPartition} from './mesh-geometry'

/** Split by complete triangles in source order after normal and light baking.
 * 8192 vertices cap even the four-component colour upload at 128 KiB. */
export function uploadChunks(source:RenderPartition,limit=8192):RenderPartition[]{
 if(!Number.isInteger(limit)||limit<3||limit>65535)throw RangeError('Invalid upload limit')
 if(source.positions.length<=limit*3&&source.indices.length<=limit*3)return [source]
 const out:RenderPartition[]=[]
 const remap=new Map<number,number>(),vertices:number[]=[],indices:number[]=[]
 function attribute(values:ArrayLike<number>,stride:number){
  if(!values.length)return new Float32Array(0)
  const a=new Float32Array(vertices.length*stride)
  for(let v=0;v<vertices.length;v++){
   const offset=vertices[v]*stride
   for(let j=0;j<stride;j++)a[v*stride+j]=values[offset+j]
  }
  return a
 }
 function flush(){
  if(!indices.length)return
  out.push({
   key:source.key+'-slice-'+out.length,skyBaked:source.skyBaked,
   positions:attribute(source.positions,3),normals:attribute(source.normals,3),
   uvs:attribute(source.uvs,2),colors:attribute(source.colors,4),
   land:source.land?attribute(source.land,3):undefined,
   sourceVertices:source.sourceVertices?vertices.map(i=>source.sourceVertices![i]):undefined,
   indices:Uint16Array.from(indices)
  })
  remap.clear();indices.length=vertices.length=0
 }
 for(let i=0;i<source.indices.length;i+=3){
  if(vertices.length+3>limit||indices.length+3>limit*3)flush()
  for(let j=i;j<i+3;j++){
   const original=source.indices[j]
   let mapped=remap.get(original)
   if(mapped===undefined){mapped=vertices.length;remap.set(original,mapped);vertices.push(original)}
   indices.push(mapped)
  }
 }
 flush()
 return out
}
