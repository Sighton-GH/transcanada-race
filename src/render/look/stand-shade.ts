import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture'
import {Constants} from '@babylonjs/core/Engines/constants'
import type {Scene} from '@babylonjs/core/scene'
const N=512
export const cell=(x:number,z:number)=>(Math.floor(x/8)&511)+N*(Math.floor(z/8)&511)
class StandShade {
 brightness=0
 private counts=new Uint32Array(N*N)
 private data=new Uint8Array(N*N)
 private tiles=new Map<string,number[]>()
 readonly map:RawTexture
 private dirty=false
 constructor(scene:Scene){
  this.map=new RawTexture(this.data,N,N,Constants.TEXTUREFORMAT_R,scene,false,false,Constants.TEXTURE_BILINEAR_SAMPLINGMODE)
  scene.onBeforeRenderObservable.add(()=>{if(this.dirty){this.map.update(this.data);this.dirty=false}})
 }
 private change(i:number,d:number){
  this.counts[i]+=d;this.data[i]=Math.min(255,this.counts[i]*64);this.dirty=true
 }
 plot(id:string,list:Float32Array){
  this.remove(id)
  const cells:number[]=[]
  for(let k=0;k<list.length;k+=5)if(list[k+3]>3){
   const i=cell(list[k],list[k+2]);cells.push(i);this.change(i,1)
  }
  this.tiles.set(id,cells)
 }
 lamps(id:string,heads:Float32Array,anchor:{x:number;z:number}){
  this.remove(id)
  const cells:number[]=[]
  for(let k=0;k+3<heads.length;k+=4){
   const x=heads[k]+anchor.x,z=heads[k+2]+anchor.z
   for(let a=-3;a<=3;a++)for(let b=-3;b<=3;b++){
    const u=Math.floor(x/8)*8+a*8+4,v=Math.floor(z/8)*8+b*8+4
    const i=cell(u,v),strength=Math.round(4*Math.exp(-((u-x)**2+(v-z)**2)/146))
    for(let n=0;n<strength;n++){cells.push(i);this.change(i,1)}
   }
  }
  this.tiles.set(id,cells)
 }
 remove(id:string){
  const old=this.tiles.get(id)
  if(old){for(const i of old)this.change(i,-1);this.tiles.delete(id)}
 }
}
const registry=new WeakMap<Scene,StandShade>()
export function stands(scene:Scene){
 let map=registry.get(scene)
 if(!map){map=new StandShade(scene);registry.set(scene,map)}
 return map
}

const pools=new WeakMap<Scene,StandShade>()
export function streetPools(scene:Scene){
 let map=pools.get(scene)
 if(!map){map=new StandShade(scene);pools.set(scene,map)}
 return map
}
