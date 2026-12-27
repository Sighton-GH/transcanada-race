import {DropMotion} from './drop-motion'
import type {Scene} from '@babylonjs/core/scene'
import type {Camera} from '@babylonjs/core/Cameras/camera'
import type {RenderTargetWrapper} from '@babylonjs/core/Engines/renderTargetWrapper'
import {ShaderStore} from '@babylonjs/core/Engines/shaderStore'
import {ShaderLanguage} from '@babylonjs/core/Materials/shaderLanguage'
import {ThinTAAPostProcess} from '@babylonjs/core/PostProcesses/thinTAAPostProcess'
import {PostProcess} from '@babylonjs/core/PostProcesses/postProcess'
import {PassPostProcess} from '@babylonjs/core/PostProcesses/passPostProcess'

// A smaller jittered input and two display-sized histories. Clip history to the
// local colour distribution. Reject occlusions and unstable specular highlights.
const resolve=`
varying vUV: vec2f;
var textureSampler: texture_2d<f32>;
var textureSamplerSampler: sampler;
var previousSampler: texture_2d<f32>;
var previousSamplerSampler: sampler;
var motionSampler: texture_2d<f32>;
uniform currentWeight: f32;
uniform particles: f32;
var dropSampler: texture_2d<f32>;
uniform hasDrops: f32;
@fragment
fn main(input: FragmentInputs)->FragmentOutputs {
 let uv=input.vUV;
 let dims=vec2i(textureDimensions(textureSampler));
 let centre=vec2i(uv*vec2f(dims));
 let now=textureSample(textureSampler,textureSamplerSampler,uv);
 let motionSize=vec2i(textureDimensions(motionSampler));
 let coord=clamp(vec2i(uv*vec2f(motionSize)),vec2i(0),motionSize-vec2i(1));
 let velocity=textureLoad(motionSampler,coord,0).xy;
 var oldUV=uv+velocity;
 var old=textureSample(previousSampler,previousSamplerSampler,clamp(oldUV,vec2f(0.),vec2f(1.)));
 if(uniforms.hasDrops>0.&&uniforms.currentWeight<1.){
  let grid=vec2i(textureDimensions(dropSampler));
  let drop=textureLoad(dropSampler,clamp(vec2i(uv*vec2f(grid)),vec2i(0),grid-vec2i(1)),0);
  if(drop.b>0.){
   let candidate=uv+(drop.rg*255.-vec2f(128.))/1024.;
   let traced=textureSampleLevel(previousSampler,previousSamplerSampler,candidate,0.);
   if(all(candidate>=vec2f(0.))&&all(candidate<=vec2f(1.))&&length(traced.rgb-now.rgb)<length(old.rgb-now.rgb)*.7){
    old=mix(old,traced,drop.b);oldUV=candidate;
   }
  }
 }
 // The rigid pass misses sprayed water and some skinned wheels. Estimate
 // a residual screen-space vector where the rigid sample disagrees. Keep
 // the centre unless a neighbour matches both colour and local contrast.
 let stepUV=1./vec2f(textureDimensions(previousSampler));
 let dx=vec2f(stepUV.x,0.);
 let dy=vec2f(0.,stepUV.y);
 let err=length(now.rgb-old.rgb);
 var residual=vec2f(0.);
 if(uniforms.currentWeight<1. && err>.13-.06*uniforms.particles){
  let edge=textureSampleLevel(textureSampler,textureSamplerSampler,uv+dx,0.).rgb-
           textureSampleLevel(textureSampler,textureSamplerSampler,uv-dx,0.).rgb;
  var best=err*.75;
  for(var j=-1;j<=1;j+=1){
   for(var i=-1;i<=1;i+=1){
    if(i==0&&j==0){continue;}
    let shift=dx*f32(i)*2.+dy*f32(j)*2.;
    let at=oldUV+shift;
    if(any(at<=stepUV)||any(at>=vec2f(1.)-stepUV)){continue;}
    let alt=textureSampleLevel(previousSampler,previousSamplerSampler,at,0.);
    let delta=length(alt.rgb-now.rgb);
    if(delta<best){
     let prior=textureSampleLevel(previousSampler,previousSamplerSampler,at+dx,0.).rgb-
               textureSampleLevel(previousSampler,previousSamplerSampler,at-dx,0.).rgb;
     let score=delta+.35*length(edge-prior);
     if(score<best){best=score;residual=shift;old=alt;}
    }
   }
  }
 }
 // Divergent geometry motion near a silhouette makes history unreliable.
 var spread=0.;
 var sum=vec3f(0.);var square=vec3f(0.);
 var low=now.rgb;var high=now.rgb;
 for(var j=-1;j<=1;j+=1){
  for(var i=-1;i<=1;i+=1){
   let tap=clamp(centre+vec2i(i,j),vec2i(0),dims-vec2i(1));
   if(abs(i)+abs(j)==1){
    let neighbor=clamp(coord+vec2i(i,j),vec2i(0),motionSize-vec2i(1));
    spread=max(spread,length((textureLoad(motionSampler,neighbor,0).xy-velocity)*vec2f(motionSize)));
   }
   let c=textureLoad(textureSampler,tap,0).rgb;
   sum+=c;square+=c*c;low=min(low,c);high=max(high,c);
  }
 }
 let mean=sum/9.;
 let sigma=sqrt(max(square/9.-mean*mean,vec3f(0.)));
 let history=clamp(old.rgb,max(low,mean-sigma*1.25),min(high,mean+sigma*1.25));
 let reactive=length(history-old.rgb)/(.04+length(now.rgb));
 let transient=smoothstep(.045,.28,length(now.rgb-old.rgb));
 let edgeRisk=smoothstep(.75,4.,spread);
 let mismatch=length(old.rgb-now.rgb)/(.04+length(sigma));
 let reject=edgeRisk*smoothstep(.5,2.,mismatch);
 let weight=clamp(reject+uniforms.particles*transient*.72+uniforms.currentWeight+.42*reactive+min(.4,length(velocity+residual)*6.),0.,1.);
 let sharp=clamp(now.rgb+.18*(now.rgb-mean),low,high);
 let valid=reject<.99&&all(oldUV+residual>=stepUV*.5)&&all(oldUV+residual<=vec2f(1.)-stepUV*.5)&&uniforms.currentWeight<1.;
 fragmentOutputs.color=vec4f(select(sharp,mix(history,sharp,weight),valid),now.a);
}`

export class RoadHistory {
 factor=1
 particles=0
 private readonly drops:DropMotion
 private readonly resolve:PostProcess
 private readonly present:PassPostProcess
 private readonly jitter:ThinTAAPostProcess
 private front!:RenderTargetWrapper
 private back!:RenderTargetWrapper
 private valid=false
 private last:Camera|null=null
 constructor(private scene:Scene,private cameras:Camera[]){
  const engine=scene.getEngine()
  ShaderStore.ShadersStoreWGSL.roadResolvePixelShader=resolve
  this.drops=new DropMotion(scene)
  this.jitter=new ThinTAAPostProcess('road-jitter',scene)
  this.jitter.reprojectHistory=true
  this.jitter.disableOnCameraMove=false
  this.allocate()
  const pass=this.resolve=new PostProcess('road-resolve','roadResolve',{
   engine,size:1,textureType:2,samplingMode:2,shaderLanguage:ShaderLanguage.WGSL,
   uniforms:['currentWeight','particles','hasDrops'],samplers:['previousSampler','motionSampler','dropSampler']
  })
  pass._prePassEffectConfiguration={name:'road-motion',enabled:true,texturesRequired:[11]}
  this.present=new PassPostProcess('road-present',1,null,2,engine)
  this.present.autoClear=false
  this.present.inputTexture=this.front
  pass.onActivateObservable.add(()=>{
   if(this.front.width!==engine.getRenderWidth(true)||this.front.height!==engine.getRenderHeight(true))this.allocate()
   if(this.last!==scene.activeCamera){this.valid=false;this.last=scene.activeCamera}
   this.jitter.camera=this.last
   this.jitter.textureWidth=Math.max(1,pass.width);this.jitter.textureHeight=Math.max(1,pass.height)
   this.jitter._updateJitter()
   this.present.inputTexture=this.front
  })
  pass.onApplyObservable.add(effect=>{
   const pre=scene.prePassRenderer,index=pre?.getIndex(11)??-1
   const motion=index>=0?pre?.getRenderTarget().textures[index]:null
   if(motion)effect.setTexture('motionSampler',motion)
   else effect._bindTexture('motionSampler',this.back.texture)
   effect._bindTexture('previousSampler',this.back.texture)
   effect.setFloat('currentWeight',this.valid&&motion?this.factor:1)
   effect.setFloat('particles',this.particles)
   effect.setTexture('dropSampler',this.drops.texture)
   effect.setFloat('hasDrops',this.drops.active?1:0)
  })
  pass.onAfterRenderObservable.add(()=>{
   const last=this.back;this.back=this.front;this.front=last;this.valid=(this.scene.prePassRenderer?.getIndex(11)??-1)>=0
  })
  for(const camera of cameras){camera.attachPostProcess(pass);camera.attachPostProcess(this.present)}
 }
 private allocate(){
  const engine=this.scene.getEngine()
  const size={width:engine.getRenderWidth(true),height:engine.getRenderHeight(true)}
  const options={generateMipMaps:false,generateDepthBuffer:false,type:2,samplingMode:2}
  this.front?.dispose();this.back?.dispose()
  this.front=engine.createRenderTargetTexture(size,options)
  this.back=engine.createRenderTargetTexture(size,options)
  this.valid=false
 }
 setScale(scale:number){
  const pass=this.resolve as unknown as {_options:number}
  if(pass._options!==scale){pass._options=scale;this.valid=false}
 }
 dispose(){
  for(const camera of this.cameras){
   camera.detachPostProcess(this.resolve);camera.detachPostProcess(this.present)
  }
  this.drops.dispose();this.resolve.dispose();this.present.dispose();this.jitter.dispose()
  this.front.dispose();this.back.dispose()
 }
}
