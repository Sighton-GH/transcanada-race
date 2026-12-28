import type {Scene} from '@babylonjs/core/scene'
const targets=/^(land-wires|road-scene-(solid|coarse|laid|signs|boards|lamp)|bridge-concrete|concrete-barrier)(-|$)/
export const prepareCandidate=(name:string)=>targets.test(name)
export class IdleMaterials {
 private done=new WeakMap<object,Set<number>>()
 readonly stats={started:0,completed:0,failed:0,lastMaterial:'',lastTier:-1}
 private cursor=0
 private busy=false
 private last=0
 step(scene:Scene,ms:number,budget:number,tier:number){
  const now=performance.now()
  if(this.busy||ms>budget*.92||now-this.last<250)return
  this.last=now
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
