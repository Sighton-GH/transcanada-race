import {Mesh} from '@babylonjs/core/Meshes/mesh'
import {stageFacade} from './facades'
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
 const faces:Array<()=>void>=[]
 const staged:Mesh[]=[]
 const keys:RenderPartition["positions"][]=[]
 const release=()=>{
  for(const dispose of faces)dispose()
  faces.length=0
  for(const key of keys)prepared.delete(key)
  keys.length=0
  for(const mesh of staged)mesh.dispose(false,false)
  staged.length=0
 }
 try{
  if(kind==='building'&&surface.facades){
   for(const part of surface.facades){
    faces.push(await stageFacade(scene,part,pace))
    await pace()
   }
  }
  const parts=surface.prepared
  for(const batch of parts?.cover?Object.values(parts.cover):[parts?.surface??[]]){
   for(const part of batch){
    if(scene.isDisposed)throw new Error('Tile upload cancelled on graphics reset')
    const mesh=new Mesh('pending-surface',scene)
    staged.push(mesh);mesh.setEnabled(false)
    const colors=trials.light!=='now'&&/^(terrain|road|shoulder|structure)/.test(kind)&&!part.colors.length
      ?bakeSky(part,trials.light==='b'):part.colors
    // Each attribute is one driver submission. Yield between them even within one partition.
    mesh.setVerticesData('position',part.positions,false,3);await pace()
    mesh.setVerticesData('normal',part.normals,false,3);await pace()
    mesh.setVerticesData('uv',part.uvs,false,2);await pace()
    if(colors.length){mesh.setVerticesData('color',colors,false,4);await pace()}
    mesh.setIndices(part.indices,part.positions.length/3)
    if(scene.isDisposed||mesh.isDisposed())throw new Error('Surface lost during graphics reset')
    keys.push(part.positions);prepared.set(part.positions,mesh)
    await pace()
   }
  }
  return release
 }catch(error){release();throw error}
}
