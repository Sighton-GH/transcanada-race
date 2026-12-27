import {trials} from '../trials/pack-1'
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh'
import type {Plane} from '@babylonjs/core/Maths/math.plane'

export function tileGroup(x:number,z:number){return Math.floor(x/512)+','+Math.floor(z/512)}
class Group {
 x=0;y=0;z=0;r=-1;visible=true;pass=-1
 get centerWorld(){return this}
 get radiusWorld(){return this.r}
 add(mesh:AbstractMesh){
  const ball=mesh.getBoundingInfo().boundingSphere,p=ball.centerWorld
  if(this.r<0){this.x=p.x;this.y=p.y;this.z=p.z}
  this.r=Math.max(this.r,Math.hypot(p.x-this.x,p.y-this.y,p.z-this.z)+ball.radiusWorld)
 }
 test(planes:Plane[]){
  this.visible=true
  for(let i=0;i<planes.length;i++){
   const p=planes[i],n=p.normal
   if(n.x*this.x+n.y*this.y+n.z*this.z+p.d < -this.r-1){this.visible=false;break}
  }
 }
}
// Keep Babylon's own per-pass fast bundles and live uniforms. Only cache
// membership for frozen tile pieces. Never snapshot a dynamic whole scene.
export class StaticGroups {
 private groups=new Map<string|number,Group>()
 private members=new WeakMap<AbstractMesh,Group>()
 reset(meshes:AbstractMesh[]){
  this.groups.clear();this.members=new WeakMap()
  for(const mesh of meshes){
   if(!mesh.isWorldMatrixFrozen||!mesh.name.startsWith('streamed-')||mesh.hasThinInstances)continue
   const p=mesh.getBoundingInfo().boundingSphere.centerWorld
   const key=trials.record==='c'?mesh.uniqueId:trials.record==='b'?(mesh.material?.uniqueId??-1):tileIds.get(mesh)??tileGroup(p.x,p.z)
   let group=this.groups.get(key)
   if(!group)this.groups.set(key,group=new Group())
   group.add(mesh);this.members.set(mesh,group)
  }
 }
 update(planes:Plane[]){for(const group of this.groups.values())group.test(planes)}
 outside(mesh:AbstractMesh){return this.members.get(mesh)?.visible===false}
}

// Shared conservative bounds for the same tile in a mirror or a sun cascade.
// Membership changes on streaming and material swaps, while each pass sees live planes.
const tileIds=new WeakMap<AbstractMesh,string>()
export function identifyTile(mesh:AbstractMesh,id:string){tileIds.set(mesh,id)}
const groupIndex=new WeakMap<AbstractMesh,Group>()
export function refreshPassGroups(still:Iterable<AbstractMesh>){
 if(trials.record==='now')return
 const groups=new Map<string|number,Group>()
 for(const mesh of still){
  if(!mesh.isWorldMatrixFrozen||mesh.hasThinInstances||mesh.hasInstances)continue
  const key=trials.record==='a'?tileIds.get(mesh)??mesh.uniqueId:
   trials.record==='b'?mesh.material?.uniqueId??mesh.uniqueId:mesh.uniqueId
  let group=groups.get(key)
  if(!group)groups.set(key,group=new Group())
  group.add(mesh);groupIndex.set(mesh,group)
 }
}
let serial=0
export function beginGroupPass(){return ++serial}
export function outsideMirror(mesh:AbstractMesh,pass:number,planes:Plane[]){
 if(!mesh.isWorldMatrixFrozen)return false
 const group=groupIndex.get(mesh)
 if(!group)return false
 if(group.pass!==pass){group.test(planes);group.pass=pass}
 return !group.visible
}
export function shadowGroup(mesh:AbstractMesh){return mesh.isWorldMatrixFrozen?groupIndex.get(mesh):undefined}
