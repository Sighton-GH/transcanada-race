import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture'
import {Constants} from '@babylonjs/core/Engines/constants'
import type {Scene} from '@babylonjs/core/scene'
import type {SkyState} from './sky-dome'
const W=256,H=128
export const deckThickness=(season:string|undefined,cover:number)=>
 (season==='winter'||season==='christmas'?.42:season==='summer'?1.18:.74)+.28*cover

export function billow(x:number,z:number,y:number){
 const warp=Math.sin(z*.73+x*.4)*.6
 return .46+.17*Math.sin(x+warp)+.15*Math.cos(z*1.31+y)+.13*Math.sin(x*2.7-z+warp)
  +.09*Math.cos(z*4.3+x*3.1+y*2)+.055*Math.sin(x*9.3-z*6.9+y*4)-.9*(y-.42)**2
}
// Quarter-scale hemispherical atlas. Keep the last full sweep until the new
// sweep finishes. Lock the wind origin for all sixteen strips.
export class CloudCache {
 private bytes=new Uint8Array(W*H*4)
 readonly texture:RawTexture
 blend=0
 private fadeStart=0
 private sx=0
 private sz=0
 private row=0
 private originX=0
 private originZ=0
 private base=1.6
 private depth=.84
 private preview=true
 private firstFade=0
 private cover=0
 private last=-Infinity
 constructor(scene:Scene){
  this.texture=new RawTexture(this.bytes,W,H,Constants.TEXTUREFORMAT_RGBA,scene,false,false,Constants.TEXTURE_BILINEAR_SAMPLINGMODE)
  this.texture.wrapV=Constants.TEXTURE_CLAMP_ADDRESSMODE
 }
 update(s:SkyState,slow:boolean){
  if(this.lastReady)this.firstFade=Math.min(1,this.firstFade+.08)
  this.blend=this.lastReady&&this.firstFade<1?this.firstFade:this.lastReady?Math.min(1,Math.abs(s.timeS-this.fadeStart)/(slow?1.75:.15)):0
  if(this.row===0){
   if(Math.abs(s.timeS-this.last)<(slow?2:.16))return
   this.sx=s.sun.x;this.sz=s.sun.z
   this.last=s.timeS;this.originX=(s.x+s.timeS*9)/820;this.originZ=(s.z+s.timeS*3.5)/820;this.cover=s.overcast
   const cold=s.season==='winter'||s.season==='christmas'
   this.base=(cold?1.37:1.87)-.68*this.cover
   this.depth=deckThickness(s.season,s.overcast)
   if(cold)this.cover+=.12
   if(this.preview){
    // A coarse one-sample sky for the initial frames. Keep it in both
    // channels until all strips of the full integration are available.
    for(let j=0;j<H;j+=4){
     const up=(j+2)/H,slope=Math.sqrt(1-up*up)/(up+.065)*(this.base+.45*this.depth)
     for(let i=0;i<W;i+=4){
      const theta=((i+2)/W-.5)*Math.PI*2
      const density=billow(this.originX+slope*Math.cos(theta),this.originZ+slope*Math.sin(theta),.45)+this.cover*.43-.53
      const a=255*Math.max(0,Math.min(1,density*4))
      for(let y=j;y<j+4;y++)for(let x=i;x<i+4;x++){
       const k=(y*W+x)*4
       this.bytes[k]=this.bytes[k+2]=a;this.bytes[k+1]=this.bytes[k+3]=a*.54
      }
     }
    }
    this.texture.update(this.bytes)
    this.preview=false
   }
  }
  const end=this.row+8
  for(;this.row<end;this.row++){
   const up=(this.row+.5)/H,slope=Math.sqrt(1-up*up)/(up+.065)
   for(let i=0;i<W;i++){
    const theta=((i+.5)/W-.5)*Math.PI*2,x=slope*Math.cos(theta),z=slope*Math.sin(theta)
    let pass=1,light=0
    const n=slow?1:5
    for(let j=0;j<n;j++){
     const h=(j+.5)/n,r=this.base+h*this.depth,u=this.originX+x*r,v=this.originZ+z*r
     const density=billow(u,v,h)+this.cover*.43-.53
     const hit=pass*Math.min(1,Math.max(0,density)*(slow?4:2))
     light+=hit*Math.max(.08,.21+h*.66+.7*(density+.53-this.cover*.43-billow(u+this.sx*.32,v+this.sz*.32,h+.18)))
     pass-=hit
    }
    const k=4*(this.row*W+i)
    this.bytes[k+2]=this.bytes[k];this.bytes[k+3]=this.bytes[k+1]
    this.bytes[k]=255*(1-pass);this.bytes[k+1]=Math.min(255,light*255)

   }
  }
  if(this.row===H){this.texture.update(this.bytes);this.row=0;this.blend=0;this.fadeStart=this.lastReady?s.timeS:s.timeS-2;this.lastReady=true}
 }
 private lastReady=false
}
