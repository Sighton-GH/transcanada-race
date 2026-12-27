import {trials} from '../trials/pack-1'
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh'
import type {Plane} from '@babylonjs/core/Maths/math.plane'

export function tileGroup(x:number,z:number){return Math.floor(x/512)+','+Math.floor(z/512)}
class Group {
 x=0;y=0;z=0;r=-1;visible=true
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
   const key=trials.record==='c'?mesh.uniqueId:trials.record==='b'?(mesh.material?.uniqueId??-1):tileGroup(p.x,p.z)
   let group=this.groups.get(key)
   if(!group)this.groups.set(key,group=new Group())
   group.add(mesh);this.members.set(mesh,group)
  }
 }
 update(planes:Plane[]){for(const group of this.groups.values())group.test(planes)}
 outside(mesh:AbstractMesh){return this.members.get(mesh)?.visible===false}
}
