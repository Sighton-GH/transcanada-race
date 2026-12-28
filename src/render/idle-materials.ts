import {Mesh} from '@babylonjs/core/Meshes/mesh'
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer'
import type {RoadScenesVisual} from './road-scenes'
import type {Scene} from '@babylonjs/core/scene'
const targets=/^(land-wires|road-scene-(solid|coarse|laid|signs|boards|lamp)|bridge-concrete|concrete-barrier)(-|$)/
export const prepareCandidate=(name:string)=>targets.test(name)
export class IdleMaterials {
 private done=new WeakMap<object,Set<number>>()
 readonly stats={started:0,completed:0,failed:0,lastMaterial:'',lastTier:-1}
 private cursor=0
 private busy=false
 private last=0
 private pending:Mesh[]=[]
 private seeded=false
 private seed(scene:Scene,roads:RoadScenesVisual){
  this.seeded=true
  for(const name of ['land-wires','bridge-concrete','bridge-concrete-minimum-lit-diffuse','concrete-barrier','concrete-barrier-minimum-lit-diffuse']){
   const material=scene.getMaterialByName(name)
   if(!material)continue
   const m=new Mesh('idle-'+name,scene)
   m.setEnabled(false);m.isPickable=false
   m.setVerticesData('position',[0,0,0,0,0,1,1,0,0],false,3)
   if(name==='land-wires'){
    const engine=scene.getEngine()
    m.setVerticesBuffer(new VertexBuffer(engine,new Int8Array(12),'normal',{size:4,type:VertexBuffer.BYTE,normalized:true}))
    m.setVerticesBuffer(new VertexBuffer(engine,new Uint8Array(12),'thingColour',{size:4,type:VertexBuffer.UNSIGNED_BYTE,normalized:true}))
    m.setVerticesData('thingCoords',new Float32Array(12),false,4)
   }else{
    m.setVerticesData('normal',[0,1,0,0,1,0,0,1,0],false,3)
    m.setVerticesData('uv',[0,0,0,1,1,0],false,2)
    m.receiveShadows=true
   }
   m.setIndices(new Uint32Array([0,1,2]));m.material=material
   this.pending.push(m)
  }
  this.pending.push(...roads.idleProbes())
 }
 step(scene:Scene,ms:number,budget:number,tier:number,roads?:RoadScenesVisual){
  const now=performance.now()
  if(this.busy||ms>budget*.92||now-this.last<250)return
  this.last=now
  if(roads&&!this.seeded)this.seed(scene,roads)
  const probe=this.pending.shift()
  if(probe){
   const material=probe.material
   if(!material||probe.isDisposed())return
   this.busy=true;this.stats.started++;this.stats.lastMaterial=material.name;this.stats.lastTier=tier
   void material.forceCompilationAsync(probe,{useInstances:probe.hasThinInstances})
    .then(()=>{this.stats.completed++},()=>{this.stats.failed++})
    .finally(()=>{this.busy=false;if(!probe.isDisposed())probe.dispose()})
   return
  }
  const list=scene.meshes
  for(let n=0;n<Math.min(120,list.length);n++){
   if(this.cursor>=list.length)this.cursor=0
   const mesh=list[this.cursor++],m=mesh.material
   if(!m||mesh.isDisposed()||!mesh.subMeshes?.length||!prepareCandidate(m.name))continue
   let variants=this.done.get(m)
   if(!variants){variants=new Set<number>();this.done.set(m,variants)}
   const key=tier*32+Number(mesh.hasThinInstances)+2*Number(mesh.isVerticesDataPresent('color'))+
     4*Number(mesh.isVerticesDataPresent('uv'))+8*Number(mesh.isVerticesDataPresent('normal'))+16*Number(mesh.hasVertexAlpha)
   if(variants.has(key))continue
   variants.add(key);this.busy=true
   this.stats.started++;this.stats.lastMaterial=m.name;this.stats.lastTier=tier
   void m.forceCompilationAsync(mesh,{useInstances:mesh.hasThinInstances}).then(()=>{this.stats.completed++},()=>{this.stats.failed++;variants.delete(key)}).finally(()=>{this.busy=false})
   break
  }
 }
}
