import {DefaultRenderingPipeline} from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import {ImageProcessingConfiguration} from '@babylonjs/core/Materials/imageProcessingConfiguration';
import {ColorCurves} from '@babylonjs/core/Materials/colorCurves';
import type {Camera} from '@babylonjs/core/Cameras/camera';
import type {Scene} from '@babylonjs/core/scene';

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
 * 2 FXAA and bloom (bright sky, sun and lamps glow), 3 multisampling and finer bloom.
 */
export class PostEffects {
 private pipeline:DefaultRenderingPipeline|null=null;private level=-1;
 constructor(private readonly scene:Scene,private readonly cameras:()=>Camera[],private readonly webgl2:boolean){applyGrade(scene);}
 setLevel(level:number){
  if(level===this.level)return;this.level=level;this.pipeline?.dispose();this.pipeline=null;
  if(level<=0){applyGrade(this.scene);return;}
  const p=new DefaultRenderingPipeline('tcr-post',true,this.scene,this.cameras());
  p.imageProcessingEnabled=true;p.fxaaEnabled=level<3||!this.webgl2;
  if(level>=3&&this.webgl2)p.samples=4;
  p.bloomEnabled=level>=2;p.bloomThreshold=0.82;p.bloomWeight=level>=3?0.32:0.25;p.bloomKernel=level>=3?96:64;p.bloomScale=level>=3?0.5:0.35;
  this.pipeline=p;applyGrade(this.scene);
 }
 get enabled(){return !!this.pipeline;}
 dispose(){this.pipeline?.dispose();this.pipeline=null;}
}
