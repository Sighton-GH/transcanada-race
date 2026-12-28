import type {Scene} from '@babylonjs/core/scene'
const targets=/^(land-wires|road-scene-(solid|coarse|signs|boards|lamp)|bridge-concrete|concrete-barrier)(-|$)/
export const prepareCandidate=(name:string)=>targets.test(name)
export class IdleMaterials {
 private done=new Set<string>()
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
   const key=m.uniqueId+'/'+tier+'/'+Number(mesh.hasThinInstances)
   if(this.done.has(key))continue
   this.done.add(key);this.busy=true
   void m.forceCompilationAsync(mesh,{useInstances:mesh.hasThinInstances}).catch(()=>this.done.delete(key)).finally(()=>{this.busy=false})
   break
  }
 }
}
