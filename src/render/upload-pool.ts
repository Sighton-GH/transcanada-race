import {Mesh} from '@babylonjs/core/Meshes/mesh'
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData'
import type {Scene} from '@babylonjs/core/scene'
import type {RenderPartition} from './mesh-geometry'
import type {SurfaceMesh} from './world'
import {trials} from '../trials/pack-1'
import {bakeSky} from './openness'

// Key by vertex buffer. Adding bed coordinates can wrap a partition in another object.
const prepared=new WeakMap<RenderPartition['positions'],Mesh>()
export function adoptBuffers(part:RenderPartition,mesh:Mesh){
 const source=prepared.get(part.positions)
 if(!source?.geometry||source.getScene()!==mesh.getScene())return false
 source.geometry.applyToMesh(mesh)
 return true
}
export async function uploadPartitions(scene:Scene,surface:SurfaceMesh,kind:string,pace:()=>Promise<void>){
 const staged:Mesh[]=[]
 const keys:RenderPartition["positions"][]=[]
 const release=()=>{
  for(const key of keys)prepared.delete(key)
  keys.length=0
  for(const mesh of staged)mesh.dispose(false,false)
  staged.length=0
 }
 try{
  const parts=surface.prepared
  for(const batch of parts?.cover?Object.values(parts.cover):[parts?.surface??[]]){
   for(const part of batch){
    if(scene.isDisposed)throw new Error('Tile upload cancelled on graphics reset')
    const mesh=new Mesh('pending-surface',scene)
    staged.push(mesh);mesh.setEnabled(false)
    const data=new VertexData()
    data.positions=part.positions;data.indices=part.indices;data.normals=part.normals;data.uvs=part.uvs
    data.colors=trials.light!=='now'&&/^(terrain|road|shoulder|structure)/.test(kind)&&!part.colors.length
      ?bakeSky(part,trials.light==='b'):part.colors
    data.applyToMesh(mesh)
    keys.push(part.positions);prepared.set(part.positions,mesh)
    await pace()
   }
  }
  return release
 }catch(error){release();throw error}
}
