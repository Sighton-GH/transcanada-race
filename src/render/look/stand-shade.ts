import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture'
import {Constants} from '@babylonjs/core/Engines/constants'
import type {Scene} from '@babylonjs/core/scene'
export const poolIntensity=(dx:number,dz:number)=>Math.round(255*Math.exp(-(dx*dx+dz*dz)/146))
const N=512
export const cell=(x:number,z:number)=>(Math.floor(x/8)&511)+N*(Math.floor(z/8)&511)
class StandShade {
 brightness=0
 private counts:Uint32Array
 private data:Uint8Array
 private tiles=new Map<string,number[]>()
 readonly map:RawTexture
 private dirty=false
 constructor(scene:Scene,coloured=false){
  this.counts=new Uint32Array(N*N*(coloured?4:1))
  this.data=new Uint8Array(this.counts.length)
  this.map=new RawTexture(this.data,N,N,coloured?Constants.TEXTUREFORMAT_RGBA:Constants.TEXTUREFORMAT_R,scene,false,false,Constants.TEXTURE_BILINEAR_SAMPLINGMODE)
  scene.onBeforeRenderObservable.add(()=>{if(this.dirty){this.map.update(this.data);this.dirty=false}})
 }
 private change(i:number,d:number){
  this.counts[i]+=d;this.data[i]=Math.min(255,this.counts[i]*(this.data.length>N*N?1:64));this.dirty=true
 }
 plot(id:string,list:Float32Array){
  this.remove(id)
  const cells:number[]=[]
  for(let k=0;k<list.length;k+=5)if(list[k+3]>3){
   const i=cell(list[k],list[k+2]);cells.push(i);this.change(i,1)
  }
  this.tiles.set(id,cells)
 }
 writeWindow(out:Float32Array,offset:number,x:number,z:number,brightness:number){
  let total=0
  for(let j=0;j<16;j++)for(let i=0;i<16;i++){
   const k=4*cell(x+8*i,z+8*j),a=brightness*this.data[k]/255,b=brightness*this.data[k+1]/255
   total+=a+b
   out[offset++]=a*.94+b*.63;out[offset++]=a*.54+b*.77;out[offset++]=a*.2+b*.91;out[offset++]=0
  }
  return Math.min(1,total/18)
 }
 lamps(id:string,heads:Float32Array,anchor:{x:number;z:number}){
  this.remove(id)
  const cells:number[]=[]
  for(let k=0;k+3<heads.length;k+=4){
   const x=heads[k]+anchor.x,z=heads[k+2]+anchor.z
   for(let a=-3;a<=3;a++)for(let b=-3;b<=3;b++){
    const u=Math.floor(x/8)*8+a*8+4,v=Math.floor(z/8)*8+b*8+4
    const i=4*cell(u,v)+(heads[k+3]?1:0),strength=poolIntensity(u-x,v-z)
    if(strength){cells.push(i*256+strength);this.change(i,strength)}
   }
  }
  this.tiles.set(id,cells)
 }
 remove(id:string){
  const old=this.tiles.get(id)
  if(old){for(const i of old){if(this.data.length>N*N)this.change(i>>>8,-(i&255));else this.change(i,-1)}this.tiles.delete(id)}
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
 if(!map){map=new StandShade(scene,true);pools.set(scene,map)}
 return map
}
