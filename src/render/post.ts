import {DefaultRenderingPipeline} from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import {FSR1RenderingPipeline} from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/fsr1RenderingPipeline';
import type {PostProcess} from '@babylonjs/core/PostProcesses/postProcess';
import {ImageProcessingConfiguration} from '@babylonjs/core/Materials/imageProcessingConfiguration';
import {ColorCurves} from '@babylonjs/core/Materials/colorCurves';
import type {Camera} from '@babylonjs/core/Cameras/camera';
import type {Scene} from '@babylonjs/core/scene';

/** How far short of full strength the upscaler sharpens, in halvings (0 is the strongest). */
const UPSCALE_SHARPNESS_STOPS=.3;

/** The film look every quality level shares: filmic (ACES) tone mapping and a gentle grade. */
export function applyGrade(scene:Scene){
 const ip=scene.imageProcessingConfiguration;
 ip.toneMappingEnabled=true;ip.toneMappingType=ImageProcessingConfiguration.TONEMAPPING_ACES;ip.exposure=1.05;ip.contrast=1.08;
 const curves=new ColorCurves();curves.globalSaturation=12;curves.highlightsHue=40;curves.highlightsDensity=8;curves.highlightsSaturation=10;curves.shadowsHue=200;curves.shadowsDensity=4;curves.shadowsSaturation=6;
 ip.colorCurves=curves;ip.colorCurvesEnabled=true;
 ip.vignetteEnabled=true;ip.vignetteWeight=0.55;ip.vignetteStretch=0.4;ip.vignetteCameraFov=0.6;
}

/**
 * Post-processing by quality level: 0 none (the grade runs in the materials), 1 FXAA,
 * 2 FXAA and bloom (bright sky, sun and lamps glow), 3 a finer, wider bloom. Multisampling (`samples`) takes the place of FXAA.
 */
export class PostEffects {
 private pipeline:DefaultRenderingPipeline|null=null;private level=-1;private samples:1|4=1;
 private upscaler:FSR1RenderingPipeline|null=null;private scale=1;
 constructor(private readonly scene:Scene,private readonly cameras:()=>Camera[],private readonly webgl2:boolean){applyGrade(scene);}
 setLevel(level:number,samples:1|4=level>=3?4:1){
  if(level===this.level&&samples===this.samples)return;this.level=level;this.samples=samples;this.upscaler?.dispose();this.upscaler=null;this.pipeline?.dispose();this.pipeline=null;
  if(level<=0){applyGrade(this.scene);this.applyScale();return;}
  const p=new DefaultRenderingPipeline('tcr-post',true,this.scene,this.cameras());
  p.imageProcessingEnabled=true;const multisampled=samples>1&&this.webgl2;p.fxaaEnabled=!multisampled;if(multisampled)p.samples=samples;
  p.bloomEnabled=level>=2;p.bloomThreshold=0.82;p.bloomWeight=level>=3?0.32:0.25;p.bloomKernel=level>=3?96:64;p.bloomScale=level>=3?0.5:0.35;
  this.pipeline=p;applyGrade(this.scene);this.applyScale();
 }
 /**
  * Draws the scene at a share of the screen's resolution and brings it back to full resolution with
  * FSR 1 (edge-aware upscaling, then sharpening), which keeps edges the browser's own stretching blurs.
  * 1 draws every pixel and takes the upscaler off.
  */
 setScale(scale:number){
  if(!(scale>0&&scale<=1))throw new Error('Invalid upscaling');
  if(scale===this.scale)return;this.scale=scale;this.applyScale();
 }
 private applyScale(){
  if(this.scale===1){this.upscaler?.dispose();this.upscaler=null;}
  else if(this.upscaler)this.upscaler.scaleFactor=1/this.scale;
  else{
   // It comes last, because it needs the finished, tone-mapped and anti-aliased picture. With no other
   // pass the scene is drawn straight into it, so it does the multisampling the canvas did.
   const u=new FSR1RenderingPipeline('tcr-upscale',this.scene,this.cameras());
   u.samples=this.pipeline?1:4;u.sharpnessStops=UPSCALE_SHARPNESS_STOPS;u.scaleFactor=1/this.scale;this.upscaler=u;
  }
  const p=this.pipeline;if(!p)return;
  // Everything before the upscaler works on the small picture. Babylon sizes these passes as a share of the screen.
  const resize=(pass:PostProcess|undefined,share:number)=>{if(pass)(pass as unknown as {_options:number})._options=share*this.scale;};
  resize(p.imageProcessing,1);resize(p.fxaa,1);
  const bloom=p.bloomEnabled?(p as unknown as {bloom:{_effects:PostProcess[]}}).bloom._effects:[];
  bloom.forEach((pass,i)=>resize(pass,i===0?1:p.bloomScale));
  if(bloom.length)p.bloomKernel=(this.level>=3?96:64)*this.scale;
 }
 get enabled(){return !!this.pipeline;}
 /** Whether the picture is being upscaled. */
 get upscaling(){return !!this.upscaler;}
 dispose(){this.upscaler?.dispose();this.upscaler=null;this.pipeline?.dispose();this.pipeline=null;}
}
