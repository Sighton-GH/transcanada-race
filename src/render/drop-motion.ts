import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture'
import {Texture} from '@babylonjs/core/Materials/Textures/texture'
import type {Scene} from '@babylonjs/core/scene'
import type {Vector3} from '@babylonjs/core/Maths/math.vector'

const width=320,height=180
const fields=new WeakMap<Scene,DropMotion>()
export function dropMotion(scene:Scene){return fields.get(scene)}
export function wrapDrop(x:number,size:number){return x-Math.floor(x/size+.5)*size}
const fract=(x:number)=>x-Math.floor(x)
/** Sparse screen velocities for the transparent weather pass. RG is previous
 * minus current UV, B is coverage. Never override a stable opaque sample. */
export class DropMotion {
 private pixels=new Uint8Array(width*height*4)
 private previous=new Float32Array(0)
 private stamp=new Uint32Array(0)
 private frame=0
 readonly texture:RawTexture
 active=false
 constructor(private scene:Scene){
  this.texture=RawTexture.CreateRGBATexture(this.pixels,width,height,scene,false,false,Texture.NEAREST_SAMPLINGMODE)
  fields.set(scene,this)
 }
 dispose(){
  if(fields.get(this.scene)===this)fields.delete(this.scene)
  this.texture.dispose()
 }
 start(){
  this.frame++
  this.active=false
 }
 update(eye:Vector3,state:Record<string,number[]>,ranges:readonly [number,number][],seeds:Float32Array,puffs:Float32Array){
  if(!this.stamp.length){
   this.stamp=new Uint32Array(seeds.length/16)
   this.previous=new Float32Array(this.stamp.length*2)
  }
  this.pixels.fill(0)
  const view=this.scene.activeCamera?.getTransformationMatrix().m
  if(!view)return
  const wind=state.fallWind,origin=state.fallEye,snow=state.fallHow[0],time=wind[3]
  for(let kind=0;kind<4;kind++){
   const [from,count]=ranges[kind],box=kind===1?64:16
   for(let i=0;i<count;i++){
    const id=from+i,k=id*16
    let x:number,y:number,z:number
    if(kind===3){
     x=puffs[i*16];y=puffs[i*16+1];z=puffs[i*16+2]
    }else if(kind===2){
     const beat=time*3.1+seeds[k+1]*7,turn=Math.floor(beat),ground=state.fallGround,up=state.fallHowGround
     x=eye.x+wrapDrop(fract(seeds[k]+turn*.618)*32-origin[0],32)
     z=eye.z+wrapDrop(fract(seeds[k+2]+turn*.377)*32-origin[2],32)
     y=ground[1]+((ground[0]-x)*up[0]+(ground[2]-z)*up[2])/Math.max(.2,up[1])+.012+fract(beat)*.03
    }else{
     const own=fract(seeds[k]*7.31+seeds[k+1]*3.17),drift=time*(.55+.45*snow)
     x=eye.x+wrapDrop(seeds[k]*box+wind[0]*drift+snow*Math.sin(time*1.9+own*43)*.22-origin[0],box)
     y=eye.y+wrapDrop(seeds[k+1]*box*.5-time*(snow?.9+.7*own:7+2.2*own)+snow*Math.sin(time*1.1+own*17)*.08-origin[1],box*.5)
     z=eye.z+wrapDrop(seeds[k+2]*box+wind[2]*drift+snow*Math.cos(time*1.6+own*71)*.22-origin[2],box)
    }
    const w=x*view[3]+y*view[7]+z*view[11]+view[15]
    if(w<=.1)continue
    const u=.5+.5*(x*view[0]+y*view[4]+z*view[8]+view[12])/w
    const v=.5-.5*(x*view[1]+y*view[5]+z*view[9]+view[13])/w
    if(!(u>=0&&u<1&&v>=0&&v<1))continue
    const du=this.previous[id*2]-u,dv=this.previous[id*2+1]-v
    this.previous[id*2]=u;this.previous[id*2+1]=v
    const last=this.stamp[id];this.stamp[id]=this.frame
    if(!last||last!==this.frame-1||Math.abs(du)>.12||Math.abs(dv)>.12)continue
    const a=Math.floor(u*width),b=Math.floor(v*height)
    const radius=kind===3?Math.min(6,Math.ceil(height*puffs[i*16+3]/w)):0
    for(let j=Math.max(0,b-radius);j<=Math.min(height-1,b+radius);j++){
     for(let h=Math.max(0,a-radius);h<=Math.min(width-1,a+radius);h++){
      const offset=(j*width+h)*4
      this.pixels[offset]=128+Math.round(du*1024)
      this.pixels[offset+1]=128+Math.round(dv*1024)
      this.pixels[offset+2]=kind===3?180:128
      this.active=true
     }
    }
   }
  }
  if(this.active)this.texture.update(this.pixels)
 }
}
