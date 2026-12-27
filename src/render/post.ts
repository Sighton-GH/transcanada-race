import {trials} from '../trials/pack-1'
import {RoadHistory} from './road-history'
import {currentShare,particleResponse} from './history-weight'
import {TAARenderingPipeline} from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/taaRenderingPipeline'
import {isMobileDevice} from '../app/device'
import {DefaultRenderingPipeline} from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import {FSR1RenderingPipeline} from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/fsr1RenderingPipeline';
import type {PostProcess} from '@babylonjs/core/PostProcesses/postProcess';
import {ImageProcessingConfiguration} from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type {Camera} from '@babylonjs/core/Cameras/camera';
import type {Scene} from '@babylonjs/core/scene';
import {installFilm} from './look/film';
import {glareFrom,glareSetting,installGlare} from './look/glare';
import {ContactShade,DISTANCE_SCALE,SHADE_PAIRS} from './look/contact-shade';
import {SceneLight} from './look/scene-light';

/** How far short of full strength the upscaler sharpens, in halvings (0 is the strongest). */
const UPSCALE_SHARPNESS_STOPS=.3;

/** The film look every quality level shares: one curve from light to display (look/film.ts) and slightly darker corners. */
export function applyGrade(scene:Scene){
 installFilm();const ip=scene.imageProcessingConfiguration;
 ip.toneMappingEnabled=true;ip.toneMappingType=ImageProcessingConfiguration.TONEMAPPING_ACES;ip.contrast=1;ip.colorCurvesEnabled=false;
 ip.vignetteEnabled=true;ip.vignetteWeight=0.55;ip.vignetteStretch=0.4;ip.vignetteCameraFov=0.6;
}

/**
 * Post-processing by quality level: 0 none (the grade runs in the materials), 1 FXAA,
 * 2 FXAA and bloom (the sun, its glints and lamps glow), 3 a finer, wider bloom. Multisampling (`samples`) takes the place of FXAA.
 */
function thisDesktop(){return typeof navigator!=='undefined'&&!isMobileDevice()}
export class PostEffects {
 private temporal:TAARenderingPipeline|RoadHistory|null=null
 private readonly desktop=thisDesktop()
 private eligible=false
 private pipeline:DefaultRenderingPipeline|null=null;private shade:ContactShade|null=null;private level=-1;private samples:1|4=1;private pairs=0;
 private upscaler:FSR1RenderingPipeline|null=null;private scale=1;private glare=2;private tall=1;
 constructor(private readonly scene:Scene,private readonly cameras:()=>Camera[],private readonly webgl2:boolean){applyGrade(scene);}
 /** `detail`: the look level, which the shade where things meet goes by (look/contact-shade.ts). */
 setLevel(level:number,samples:1|4=level>=3?4:1,detail=0){
  const eligible=this.desktop&&this.scene.getEngine().isWebGPU&&detail>0&&level>0
  const changed=eligible!==this.eligible;this.eligible=eligible
  if(eligible&&(trials.sharp==='a'||trials.sharp==='b'))samples=1
  const pairs=trials.light==='c'&&detail>=3&&level>0&&this.scene.getEngine().getCaps().textureHalfFloatRender?Math.min(16,4+detail*2):level>0&&this.scene.getEngine().getCaps().textureHalfFloatRender?SHADE_PAIRS[Math.max(0,Math.min(SHADE_PAIRS.length-1,Math.round(detail)))]!:0;if(this.shade&&pairs)this.shade.pairs=pairs;
  if(!changed&&level===this.level&&samples===this.samples&&!pairs===!this.pairs){this.pairs=pairs;return;}this.pairs=pairs;this.temporal?.dispose();this.temporal=null;this.level=level;this.samples=samples;this.upscaler?.dispose();this.upscaler=null;this.pipeline?.dispose();this.pipeline=null;this.shade?.dispose();this.shade=null;const light=SceneLight.find(this.scene);if(light)light.distances=pairs?DISTANCE_SCALE:0;
  if(level<=0){applyGrade(this.scene);this.applyScale();return;}
  // The shade reads the scene itself, so it comes first and does the multisampling.
  const multisampled=samples>1&&this.webgl2;if(pairs){this.shade=new ContactShade(this.scene,this.cameras(),multisampled?samples:1,this.scale);this.shade.pairs=pairs;}
  if(this.eligible&&trials.sharp==='b'&&this.scene.getEngine().getCaps().textureHalfFloatRender&&this.scene.enablePrePassRenderer()){
   this.temporal=new RoadHistory(this.scene,this.cameras());this.previous=null
  }else if(this.eligible&&trials.sharp==='a'){
   const taa=new TAARenderingPipeline('road-history',this.scene,this.cameras())
   if(taa.isSupported){taa.samples=8;taa.factor=.24;taa.clampHistory=true;
    this.temporal=taa;this.previous=null}
   else taa.dispose()
  }
  const p=new DefaultRenderingPipeline('tcr-post',true,this.scene,this.cameras());
  p.imageProcessingEnabled=true;p.fxaaEnabled=!this.temporal&&!multisampled;if(multisampled&&!pairs)p.samples=samples;
  installGlare();p.bloomEnabled=level>=2;p.bloomThreshold=glareSetting(this.glare);p.bloomWeight=level>=3?0.32:0.25;p.bloomKernel=level>=3?96:64;p.bloomScale=level>=3?0.5:0.35;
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
 private previous:Camera|null=null
 private x=0;private y=0;private z=0;private fov=0
 beginFrame(dt:number,rain=0,sprayers=0){
  const camera=this.scene.activeCamera
  if(!camera||!this.temporal||trials.sharp!=='b')return
  const p=camera.position
  if(this.temporal instanceof RoadHistory)this.temporal.particles=particleResponse(rain,sprayers)
  this.temporal.factor=currentShare((p.x-this.x)**2+(p.y-this.y)**2+(p.z-this.z)**2,dt,
    this.previous!==camera||Math.abs(camera.fov-this.fov)>.03)
  this.previous=camera;this.x=p.x;this.y=p.y;this.z=p.z;this.fov=camera.fov
 }
 resetHistory(){this.previous=null}
 private applyScale(){
  this.resetHistory()
  const custom=this.temporal instanceof RoadHistory
  if(this.temporal instanceof RoadHistory)this.temporal.setScale(this.scale)
  if(this.scale===1||custom){this.upscaler?.dispose();this.upscaler=null;}
  else if(this.upscaler)this.upscaler.scaleFactor=1/this.scale;
  else{
   // It comes last, because it needs the finished, tone-mapped and anti-aliased picture. With no other
   // pass the scene is drawn straight into it, so it does the multisampling the canvas did.
   const u=new FSR1RenderingPipeline('tcr-upscale',this.scene,this.cameras());
   u.samples=this.pipeline?1:4;u.sharpnessStops=UPSCALE_SHARPNESS_STOPS;u.scaleFactor=1/this.scale;this.upscaler=u;
  }
  if(this.upscaler&&this.eligible&&trials.sharp==='c')this.upscaler.sharpnessStops=Math.max(.08,.24-(1-this.scale)*.45)
  this.shade?.setScale(this.scale);const p=this.pipeline;if(!p)return;
  // Everything before the upscaler works on the small picture. Babylon sizes these passes as a share of the screen.
  const outputScale=custom?1:this.scale
  const resize=(pass:PostProcess|undefined,share:number)=>{if(pass)(pass as unknown as {_options:number})._options=share*outputScale;};
  resize(p.imageProcessing,1);resize(p.fxaa,1);
  const bloom=p.bloomEnabled?(p as unknown as {bloom:{_effects:PostProcess[]}}).bloom._effects:[];
  bloom.forEach((pass,i)=>resize(pass,i===0?1:p.bloomScale));
  if(bloom.length)p.bloomKernel=(this.level>=3?96:64)*this.scale*this.tall;
 }
 /** What glows goes by the light there is (look/glare.ts); `open`: the share of daylight at the car. */
 setLight(sun:readonly [number,number,number],sky:readonly [number,number,number],open:number):void{
  // The glow of a lamp spreads over as much of a 2K or 4K picture as of an ordinary one. In coarse steps: a new width is a new shader.
  const tall=Math.max(.5,Math.min(2.5,Math.round(this.scene.getEngine().getRenderHeight()/1080*4)/4));if(tall!==this.tall){this.tall=tall;if(this.pipeline?.bloomEnabled)this.applyScale();}
  const from=glareFrom(sun,sky,open);if(Math.abs(from-this.glare)<.01)return;this.glare=from;if(this.pipeline?.bloomEnabled)this.pipeline.bloomThreshold=glareSetting(from);
 }
 get enabled(){return !!this.pipeline;}
 /** Whether the picture is being upscaled. */
 get upscaling(){return !!this.upscaler||this.temporal instanceof RoadHistory&&this.scale<1;}
 get reconstructs(){return this.temporal instanceof RoadHistory}
 dispose(){this.temporal?.dispose();this.temporal=null;this.upscaler?.dispose();this.upscaler=null;this.pipeline?.dispose();this.pipeline=null;this.shade?.dispose();this.shade=null;}
}
