import type {Mesh} from '@babylonjs/core/Meshes/mesh'
import type {Scene} from '@babylonjs/core/scene'
import {trials} from '../trials/pack-1'

// Babylon 9.38 creates one WebGPU bundle for each draw. Retain its validation
// and bindings. Only fold consecutive compatible draws in the same render item.
// A viewport, stencil, occlusion, target or pass change always ends a run.
interface Descriptor {colorFormats:readonly (string|null)[];depthStencilFormat?:string;sampleCount?:number;depthReadOnly?:boolean;stencilReadOnly?:boolean}
type Bundle=object
type Encoder={finish():Bundle}
type Device={createRenderBundleEncoder(options:Descriptor):Encoder}
type List={run(pass:object):void;_listLength:number;_list:{bundles?:Bundle[]}[];close():void}
type Command={name:string;args:unknown[]}
type RecordItem={mesh:Mesh;tile:string;format:string;options:Descriptor;commands:Command[]}
type Cached={parts:Bundle[];combined:Bundle}
const supported=new Set(['setPipeline','setIndexBuffer','setVertexBuffer','setBindGroup','draw','drawIndexed','drawIndirect','drawIndexedIndirect'])
const installed=new WeakMap<Scene,BundleGroups>()
const disabled=new WeakSet<Scene>()
export class BundleGroups {
 private records=new WeakMap<Bundle,RecordItem>()
 private cache=new WeakMap<Bundle,Cached[]>()
 private readonly tracked=new Map<Mesh,()=>void>()
 uses(device:Device,list:List){return this.device===device&&this.list===list}
 private active:Mesh|null=null
 private tile=''
 private readonly create:Device['createRenderBundleEncoder']
 private readonly run:List['run']
 private readonly restore:()=>void
 hits=0;builds=0
 constructor(private device:Device,private list:List,private material:boolean){
  const self=this
  this.create=device.createRenderBundleEncoder
  this.run=list.run
  const make=function(this:Device,options:Descriptor){
   const encoder=self.create.call(this,options)
   return self.active?self.capture(encoder,options,self.active,self.tile):encoder
  }
  const execute=function(this:List,pass:object){
   this.close()
   for(let i=0;i<this._listLength;i++){
    const batch=this._list[i]?.bundles
    if(batch&&batch.length>1)self.fold(batch)
   }
   self.run.call(this,pass)
  }
  this.restore=()=>{
   if(device.createRenderBundleEncoder===make)device.createRenderBundleEncoder=self.create
   if(list.run===execute)list.run=self.run
  }
  try{device.createRenderBundleEncoder=make;list.run=execute}
  catch(error){this.restore();throw error}
 }
 invalidate(){this.cache=new WeakMap()}
 dispose(){for(const release of this.tracked.values())release();this.tracked.clear();this.restore();this.invalidate();this.records=new WeakMap()}
 track(mesh:Mesh,tile:string){
  if(this.tracked.has(mesh)||typeof mesh._draw!=='function')return
  const self=this,draw=mesh._draw
  const wrapped:Mesh['_draw']=function(this:Mesh,part,mode,count){
   if(!this.isWorldMatrixFrozen||this.hasInstances||this.hasThinInstances||count&&count>1)return draw.call(this,part,mode,count)
   const before=self.active,old=self.tile
   self.active=this;self.tile=tile
   try{return draw.call(this,part,mode,count)}
   finally{self.active=before;self.tile=old}
  }
  mesh._draw=wrapped
  const release=()=>{
   if(mesh._draw===wrapped)mesh._draw=draw
   this.tracked.delete(mesh)
   mesh.onDisposeObservable?.removeCallback(release)
  }
  this.tracked.set(mesh,release)
  mesh.onDisposeObservable?.addOnce(release)
 }
 private capture(encoder:Encoder,options:Descriptor,mesh:Mesh,tile:string){
  const item:RecordItem={mesh,tile,options:{...options,colorFormats:Array.from(options.colorFormats)},format:JSON.stringify(options),commands:[]}
  let eligible=true
  const map=this.records
  // Proxy only the first recording. Subsequent fast draws issue no encoder calls.
  return new Proxy(encoder,{get(target,key){
   const method=Reflect.get(target,key,target)
   if(typeof method!=='function')return method
   return (...args:unknown[])=>{
    const result=Reflect.apply(method,target,args)
    if(key==='finish'){
     if(eligible&&item.commands.length)map.set(result as object,item)
    }else if(typeof key==='string'&&supported.has(key)&&!(key==='setBindGroup'&&args.length>2)){
     item.commands.push({name:key,args})
    }else eligible=false
    return result
   }
  }})
 }
 private match(first:RecordItem,other:RecordItem|undefined){
  return !!other&&first.format===other.format&&(this.material?
    !!first.mesh.material&&first.mesh.material===other.mesh.material:first.tile===other.tile)
 }
 // A tile or material may recur after intervening static draws. Replay the
 // entire span in original order, including the intervening commands. Never
 // cross a dynamic draw, a descriptor change or the current render item.
 private span(batch:Bundle[],start:number,first:RecordItem){
  let end=start+1
  for(let cursor=end;cursor<batch.length&&cursor<end+12;cursor++){
   const record=this.records.get(batch[cursor])
   if(!record||record.format!==first.format)break
   if(this.match(first,record))end=cursor+1
  }
  return end
 }
 private fold(batch:Bundle[]){
  let write=0
  for(let i=0;i<batch.length;){
   const start=i,first=batch[i++],item=this.records.get(first)
   if(!item){batch[write++]=first;continue}
   i=this.span(batch,start,item)
   if(i===start+1){batch[write++]=first;continue}
   // Different passes can share a leading bundle but have different visibility.
   const variants=this.cache.get(first)??[]
   let hit=false
   search:for(let v=0;v<variants.length;v++){
    const cached=variants[v]
    if(cached.parts.length!==i-start)continue
    for(let j=start;j<i;j++)if(cached.parts[j-start]!==batch[j])continue search
    for(let k=v;k>0;k--)variants[k]=variants[k-1]
    variants[0]=cached
    batch[write++]=cached.combined;this.hits++;hit=true;break
   }
   if(hit)continue
   try{
    const encoder=this.create.call(this.device,item.options)
    for(let j=start;j<i;j++){
     const commands=this.records.get(batch[j])!.commands
     for(const cmd of commands)Reflect.apply(Reflect.get(encoder,cmd.name),encoder,cmd.args)
    }
    const combined=encoder.finish()
    variants.unshift({combined,parts:batch.slice(start,i)})
    if(variants.length>3)variants.pop()
    this.cache.set(first,variants)
    this.builds++;batch[write++]=combined
   }catch{
    for(let j=start;j<i;j++)batch[write++]=batch[j]
   }
  }
  batch.length=write
 }
}
export function watchStaticMesh(mesh:Mesh,tile:string){
 if(trials.record!=='a'&&trials.record!=='b')return
 const scene=mesh.getScene(),engine=scene.getEngine()
 if(!engine.isWebGPU||disabled.has(scene))return
 let current=installed.get(scene)
 const backend=engine as unknown as {device?:Device;bundleList?:List;_device?:Device;_bundleList?:List}
 const device=backend.device??backend._device,list=backend.bundleList??backend._bundleList
 if(current&&(!device||!list||!current.uses(device,list))){
  current.dispose();installed.delete(scene);current=undefined
 }
 if(!current){
  if(!device||typeof device.createRenderBundleEncoder!=='function'||!list||
    !Array.isArray(list._list)||typeof list.run!=='function'||typeof list.close!=='function'||typeof list._listLength!=='number')return
  try{
   const groups=new BundleGroups(device,list,trials.record==='b')
   installed.set(scene,groups);current=groups
   scene.onDisposeObservable.addOnce(()=>{if(installed.get(scene)===groups){groups.dispose();installed.delete(scene)}})
  }catch{disabled.add(scene);return}
 }
 current.track(mesh,tile)
}
export function invalidateBundles(scene:Scene){installed.get(scene)?.invalidate()}
export function bundleStats(scene:Scene){
 const groups=installed.get(scene)
 return groups?{builds:groups.builds,hits:groups.hits}:null
}
