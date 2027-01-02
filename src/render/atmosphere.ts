import '@babylonjs/core/Materials/Textures/baseTexture.polynomial';
import {CubeMapToSphericalPolynomialTools} from '@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import {RenderTargetTexture} from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import {RawCubeTexture} from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {Layer} from '@babylonjs/core/Layers/layer';
import '@babylonjs/core/Layers/layerSceneComponent';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {Constants} from '@babylonjs/core/Engines/constants';
import {Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color4} from '@babylonjs/core/Maths/math.color';
import {Scene} from '@babylonjs/core/scene';
import type {Observer} from '@babylonjs/core/Misc/observable';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Material} from '@babylonjs/core/Materials/material';
import {drawOrder,type DrawPlace} from './draw-order';
import {daylight,MOONRISE,horizonHaze,skyRadiance,skySampler,sunLight,type Rgb,type Vec3Like} from './sky-model';
import {ToHalfFloat} from '@babylonjs/core/Misc/textureTools';
import {cloudDriftStep,SkyDome,SKY_LIGHT} from './look/sky-dome';
import type {MirrorPlace} from './look/mirror-grass';
import {SceneWater} from './look/water';

import {leaveOut} from './pass-lists';
import {FarTerrain,type FarSeason} from './far-terrain';
import {farForestShare} from './hill-forest';
import type {QualityProfile} from './quality';
import type {WorldRoute} from '../world/route';

/** Layer bit for the far view (sky, clouds, sun, distant mountains), drawn by its own camera. */
export const FAR_LAYER=0x10000000;
/** Width and height of the clouds' own picture, as a share of the far view's (look/sky-dome.ts). */
export const CLOUD_SHARE=.5;
export const NEAR_LAYERS=0x0fffffff;
/** The noon sun on a white surface facing it, against the sky model's light (five times the light of the whole blue sky). */
export const SUN_LIGHT=1.32;
/** Clear air along the highway: the far mountains fade but stay in sight at 40 to 60 km. */
export const CLEAR_HAZE_PER_M=1/26000;
/** The thicker air that lies in a valley on a fine day, thinning out 400 m up: it sets the ridges behind one another apart. Frost leaves less of it. */
export const VALLEY_HAZE_PER_M=1/17000;
/** The night's own light, from the moon and the towns: dark, but a road can be followed. */
export const MOONLIGHT:Rgb=[.0052,.0058,.0072];

export interface AtmosphereState {sun:Vec3Like;overcast:number;fog:number;rain:number;timeS:number;season:FarSeason;
 /** Where the camera's far land is centred, in route-frame metres (the player car). */
 focus?:{x:number;z:number};
 /** Share of the ground around that is white, 0 to 1: it lights everything from below. */
 snow?:number;/** Snow of the weather of the hour on the ground, 0 to 1. */fallen?:number;
 /** Wind of the weather, metres a second: it carries the clouds as it carries the rain. */wind?:number}

/**
 * Sky, clouds, sun and the distant land. Everything far is drawn by a second camera into a
 * background image (its own near and far planes, so mountains 60 km away keep a sharp depth
 * buffer) and the near scene is drawn over it. Colours come from sky-model, so the haze the
 * mountains fade into, the sun and sky light and the reflections all agree.
 */
export class Atmosphere {
 readonly sky:Mesh;private cloudSky:Mesh|null=null;private skyOver:Mesh|null=null;private cloudPicture:RenderTargetTexture|null=null;readonly farTerrain:FarTerrain;readonly dome:SkyDome;
 private readonly farCamera:FreeCamera;private target:RenderTargetTexture|null=null;private layer:Layer|null=null;
 private profile:QualityProfile|null=null;private sunDir=new Vector3(0,1,0);private lastSky=new Vector3(0,-2,0);private lastOvercast=-1;private lastEnv=new Vector3(0,-2,0);private lastEnvOvercast=-1;private environmentJob:Generator<void,RawCubeTexture|null,void>|null=null;private environmentTexture:RawCubeTexture|null=null;
 private beforeRender:Observer<Scene>|null=null;
 /** Local east-up-north at the player in the route frame: the sky, clouds and sun are drawn in it (src/world/race-vertical.ts). */
 private orientation=Quaternion.Identity();private up=Vector3.Up();
 private farRevision=-1;private scale=1;/** The screen the far view was last sized for. */private sizedFor='';private snowy=false;
 haze:Rgb=[0.5,0.55,0.6];sunColour:Rgb=[1,1,1];sunIntensity=2.5;zenith:Rgb=[0.1,0.2,0.4];
 /** Light on a white surface: from the sun facing it, from the sky facing up, from the ground facing down. The same numbers light every material. */
 sunLight:Rgb=[2.8,2.7,2.4];skyLight:Rgb=[.5,.6,.75];groundLight:Rgb=[.12,.13,.09];glare:Rgb=[.3,.25,.15];
 /** 0 by day to 1 when the stars are out. */
 night=0;
 /** How dark the shade of single clouds on the land is (look/scene-light.ts). */cloudShade=0;
 private measuredOvercast=-1;private measuredRain=-1;private measuredFog=-1;
 private density={hazePerM:CLEAR_HAZE_PER_M,fogPerM:0};
 /** How far the weather's wind has carried the clouds, metres, and the drive clock it was last stepped from. */
 private cloudDrift={x:0,z:0};private driftClock:number|null=null;
 constructor(private readonly scene:Scene,parent:TransformNode,route:WorldRoute){
  this.dome=new SkyDome(scene);
  this.sky=this.round('atmospheric-sky',this.dome.material);
  this.farCamera=new FreeCamera('far-view-camera',Vector3.Zero(),scene,false);this.farCamera.minZ=150;this.farCamera.maxZ=170000;this.farCamera.layerMask=FAR_LAYER;
  this.farTerrain=new FarTerrain(scene,parent,route,FAR_LAYER,NEAR_LAYERS);
  this.beforeRender=scene.onBeforeRenderObservable.add(()=>this.syncFarCamera());
  scene.setRenderingOrder(0,drawOrder(scene));this.sky.metadata={drawnLate:2};
 }
 get farEnabled(){return !!this.target;}
 /** The picture of sky, clouds and mountains behind the near scene, for the water to mirror (water-picture.ts); null where it isn't in real light. */
 get farPicture():RenderTargetTexture|null{return this.target&&(this.profile?.post??0)>0&&this.scene.getEngine().getCaps().textureHalfFloatRender?this.target:null;}
 /**
  * What the far view's share is taken of, for a whole picture drawn (`farSize`): below 1 where the near scene is upscaled (post.ts), so that the two stay in
  * step, and where it is drawn finer than the screen shows, which soft clouds and far slopes gain nothing from.
  */
 setScale(scale:number){if(scale===this.scale)return;this.scale=scale;this.sizedFor='';}
 /**
  * The far view's size in pixels. Given a share, Babylon rounds the size to a power of two and never up past the screen: a picture of 3200 x 1800 had its
  * mountains drawn at 2048 x 1024, and one of 1920 x 1080 at 1024 x 1024.
  */
 private farSize(share:number):{width:number;height:number}{
  const engine=this.scene.getEngine(),of=(n:number)=>Math.max(1,Math.round(n*share*this.scale));return {width:of(engine.getRenderWidth()),height:of(engine.getRenderHeight())};
 }
 /** Four samples a pixel where the graphics card can. Without them every ridge against the sky climbs in steps, and Babylon forgets them with every new size. */
 private smoothed(picture:RenderTargetTexture):void{if(this.scene.getEngine().getCaps().maxMSAASamples>=4)picture.samples=4;}
 private screen():string{const engine=this.scene.getEngine();return engine.getRenderWidth()+'x'+engine.getRenderHeight();}
 setQuality(profile:QualityProfile){
  this.profile=profile;const far=profile.farView>0;
  this.sky.layerMask=far?FAR_LAYER:NEAR_LAYERS;this.dome.setLevel(profile.detail);
  this.farTerrain.forest.setShare(farForestShare(profile));
  this.target?.dispose();this.target=null;this.layer?.dispose();this.layer=null;this.cloudPicture?.dispose();this.cloudPicture=this.dome.clouds=null;
  this.cloudSky?.dispose();this.skyOver?.dispose();this.cloudSky=this.skyOver=null;
  if(far){
   // With a finishing pass the picture is in real light, brighter than white in the sky: eight bits would cut it off and band it.
   const real=profile.post>0&&this.scene.getEngine().getCaps().textureHalfFloatRender;
   // Pushed first, so that the clouds are there when the far view asks for them.
   if(real&&profile.farView>=1){
    const clouds=this.cloudPicture=this.dome.clouds=new RenderTargetTexture('sky-clouds',this.farSize(profile.farView*CLOUD_SHARE),this.scene,{generateMipMaps:false,type:Constants.TEXTURETYPE_HALF_FLOAT,samplingMode:Constants.TEXTURE_BILINEAR_SAMPLINGMODE,generateDepthBuffer:false});
    // Only the far view draws these two: a mirror looks elsewhere, and draws the whole sky itself. Only where they are drawn: a drive waits until every mesh there is can be.
    this.cloudSky=this.round('sky-clouds',this.dome.cloudMaterial);this.skyOver=this.round('sky-over-clouds',this.dome.skyOverMaterial);
    for(const mesh of [this.cloudSky,this.skyOver]){mesh.layerMask=FAR_LAYER;mesh.metadata={drawnLate:2,notInMirrors:true} satisfies DrawPlace&MirrorPlace;}
    clouds.wrapU=clouds.wrapV=Constants.TEXTURE_CLAMP_ADDRESSMODE;clouds.clearColor=new Color4(0,0,0,1);/* no cloud, while their shader is still being made */clouds.activeCamera=this.farCamera;clouds.renderList=[this.cloudSky];this.scene.customRenderTargets.push(clouds);
   }
   const rtt=new RenderTargetTexture('far-view',this.farSize(profile.farView),this.scene,false,true,real?Constants.TEXTURETYPE_HALF_FLOAT:Constants.TEXTURETYPE_UNSIGNED_BYTE);rtt.activeCamera=this.farCamera;
   this.smoothed(rtt);
   rtt.renderList=this.farMeshes();leaveOut(rtt,mesh=>mesh.isInFrustum(this.scene.frustumPlanes));rtt.clearColor=new Color4(0.5,0.55,0.6,1);
   this.scene.customRenderTargets.push(rtt);this.target=rtt;this.dome.view=this.farSize(profile.farView);this.sizedFor=this.screen();
   const layer=new Layer('far-view-background',null,this.scene,true);layer.texture=rtt;layer.layerMask=NEAR_LAYERS;layer.alphaBlendingMode=Constants.ALPHA_DISABLE;/* it covers the whole screen, and its fourth channel holds distances (look/contact-shade.ts) */this.layer=layer;
  }
  this.place();
 }
 /**
  * What the far view draws, the sky last so that it is only worked out where no land hides it. The list is only replaced when a tile comes or goes: Babylon's own
  * renderListPredicate empties and refills it every frame, which marks the lighting of every mesh
  * in the scene as changed and makes each one look its shader up again.
  */
 private farMeshes():AbstractMesh[]{this.farRevision=this.farTerrain.revision;return [...this.farTerrain.meshes,this.skyOver??this.sky];}
 private syncFarCamera(){
  if(this.target&&this.farRevision!==this.farTerrain.revision)this.target.renderList=this.farMeshes();
  // Babylon works a share of the screen out once: a window that grew, or a phone that was turned, kept the old picture, blurred.
  if(this.target&&this.profile&&this.sizedFor!==this.screen()){this.sizedFor=this.screen();this.dome.view=this.farSize(this.profile.farView);this.target.resize(this.dome.view);this.smoothed(this.target);this.cloudPicture?.resize(this.farSize(this.profile.farView*CLOUD_SHARE));}
  const cam=this.scene.activeCamera;if(!cam||cam===this.farCamera)return;
  // Without a far view the dome is drawn in the near view, and still has to be sized: left at 1 m it surrounds the camera and hides everything.
  if(!this.target){this.place();return;}
  const pos=cam.globalPosition,fwd=cam.getDirection(Vector3.Forward()),up=cam.getDirection(Vector3.Up());
  this.farCamera.position.copyFrom(pos);this.farCamera.upVector.copyFrom(up);this.farCamera.setTarget(pos.add(fwd));this.farCamera.fov=cam.fov;this.farCamera.fovMode=cam.fovMode;
  this.place();
 }
 private round(name:string,material:Material):Mesh{const m=MeshBuilder.CreateSphere(name,{diameter:2,segments:24,sideOrientation:1},this.scene);m.material=material;m.isPickable=false;m.infiniteDistance=true;m.applyFog=false;m.hasVertexAlpha=false;return m;}
 /** The dome follows the camera; what is drawn on it is fixed to the land. */
 private place(){for(const dome of [this.sky,this.cloudSky,this.skyOver])dome?.scaling.setAll(this.target?150000:(this.scene.activeCamera?.maxZ??6000)*0.92);}
 /** Haze density per metre for the far view (and the near view when it is on). */
 /** Height above the sea of the far land there, or null where none is loaded. */
 landHeight(lat:number,lon:number):number|null{return this.farTerrain.heightAt(lat,lon);}
 get hazeDensity(){return this.density.hazePerM+this.density.fogPerM;}
 get air(){return this.density;}
 /** Turns the sky dome and cloud layer from the frame's axes onto the local axes at the player. */
 setOrientation(rotation:Quaternion){this.orientation.copyFrom(rotation);this.up=Vector3.Up().applyRotationQuaternion(rotation);this.dome.setAxes(Vector3.Right().applyRotationQuaternion(rotation),this.up,Vector3.Forward().applyRotationQuaternion(rotation));}
 update(state:AtmosphereState){
  const {sun,fog,rain}=state,overcast=Math.min(1,state.overcast),turbidity=1+fog*2+rain;
  const snowy=state.season==='christmas'||(state.snow??0)>(this.snowy?.4:.6);
  // Only the light depends on these exact inputs. Clouds still drift and the land still streams every frame.
  if(this.sunDir.x!==sun.x||this.sunDir.y!==sun.y||this.sunDir.z!==sun.z||this.measuredOvercast!==overcast||this.measuredFog!==fog||this.measuredRain!==rain||snowy!==this.snowy){
   if(snowy!==this.snowy)this.lastEnv.set(0,-2,0);
   this.snowy=snowy;this.sunDir.set(sun.x,sun.y,sun.z);this.measuredOvercast=overcast;this.measuredFog=fog;this.measuredRain=rain;
   this.measureLight(state,turbidity,overcast,snowy);
  }
  // The clouds go where the wind takes them, a step at a time from the drive's own clock: a wind that ramps never jerks them, and a seek moves them a metre or two.
  const since=this.driftClock===null?0:Math.max(0,Math.min(1,state.timeS-this.driftClock));this.driftClock=state.timeS;
  this.cloudDrift=cloudDriftStep(this.cloudDrift,state.wind??0,since);
  this.dome.update({sun,turbidity,overcast,sunColour:this.sunLight,skyColour:this.skyLight,haze:this.haze,hazePerM:this.density.hazePerM,x:state.focus?.x??0,z:state.focus?.z??0,timeS:state.timeS,night:this.night*this.night,fog:Math.min(1,Math.max(0,fog-.06)*2.6),drift:this.cloudDrift});
  const water=SceneWater.find(this.scene);
  if(water)water.paintSky(sun,turbidity,overcast,fog,this.haze,SKY_LIGHT,this.sunDir.applyRotationQuaternion(this.orientation));
  const haze=this.haze;if(this.target)this.target.clearColor.set(haze[0],haze[1],haze[2],1);
  this.scene.clearColor.set(haze[0],haze[1],haze[2],1);
  this.farTerrain.update(this.profile&&this.profile.farView>0?this.profile.farTerrainStep:0,state.season,state.focus,state.fallen);
 }
 private measureLight(state:AtmosphereState,turbidity:number,overcast:number,snowy:boolean){
  const {sun}=state;
  this.haze=horizonHaze(sun,turbidity,overcast);const light=sunLight(sun,turbidity,overcast);this.sunColour=light.colour;this.sunIntensity=light.intensity;
  this.zenith=skyRadiance({x:0,y:1,z:0},sun,turbidity,overcast);
  this.density={hazePerM:CLEAR_HAZE_PER_M*(1+overcast*1.6)+state.rain*0.00042,fogPerM:Math.max(0,state.fog-.04)*0.018+state.fog*.0006+VALLEY_HAZE_PER_M*(snowy?.4:1)};
  this.night=1-daylight(sun.y);const lift=(c:Rgb,k:number):Rgb=>[c[0]*k,c[1]*k,c[2]*k];
  this.haze=lift(this.haze,SKY_LIGHT);this.zenith=lift(this.zenith,SKY_LIGHT);this.sunLight=lift(this.sunColour,this.sunIntensity*SUN_LIGHT);
  const moon=this.night*Math.max(0,1-overcast*1.25)*Math.min(1,Math.max(0,(MOONRISE-sun.y)/.1));
  if(sun.y<=MOONRISE)this.sunLight=[MOONLIGHT[0]*moon*2,MOONLIGHT[1]*moon*2,MOONLIGHT[2]*moon*2];
  // Rain clouds and fog let next to no sun through as such: what they take comes back from the whole sky.
  const through=(1-Math.min(1,Math.max(0,state.fog-.06)*2.2))**2*(1-Math.min(1,state.rain*1.7)),lost=this.sunLight.map(v=>v*(1-through)*.3*Math.max(0,sun.y));this.sunLight=lift(this.sunLight,this.night>.98?1:through);
  // Heaps of cloud shade the land in patches; a closed sheet shades it evenly, which is in the sun's strength already.
  this.cloudShade=(1-this.night)*.62*Math.min(1,Math.max(0,overcast*8))*(1-Math.min(1,Math.max(0,overcast-.35)*3))*Math.min(1,Math.max(0,sun.y)/.12);
  this.measureSky(sun,turbidity,overcast,snowy);this.skyLight=this.skyLight.map((v,i)=>v+lost[i]!) as Rgb;
  // Looking into the sun the haze itself lights up, most with a low sun, and hardly at all under cloud.
  this.glare=lift(this.sunColour,(1-overcast)*this.sunIntensity*(.1+.32*Math.max(0,1-sun.y/.5)));
  const moved=Math.abs(this.lastSky.x-sun.x)+Math.abs(this.lastSky.y-sun.y)+Math.abs(this.lastSky.z-sun.z);
  if(moved>0.003||Math.abs(this.lastOvercast-overcast)>0.02){this.lastSky.set(sun.x,sun.y,sun.z);this.lastOvercast=overcast;this.dome.paint(sun,turbidity,overcast);}
 }
 /** The sky's light on a white surface facing up: its average over the dome, weighted by height. The ground sends a share of all light back up. */
 private measureSky(sun:Vec3Like,turbidity:number,overcast:number,snowy:boolean){
  const sum:Rgb=[0,0,0],c:Rgb=[0,0,0],sample=skySampler(sun,turbidity,overcast);let weight=0;
  for(const y of [.08,.3,.55,.85])for(let i=0;i<6;i++){const a=i/6*Math.PI*2+.3,r=Math.sqrt(1-y*y);sample({x:Math.cos(a)*r,y,z:Math.sin(a)*r},c);for(let k=0;k<3;k++)sum[k]=sum[k]!+c[k]!*y;weight+=y;}
  // Without the post pass, preserve more fill on surfaces facing away from the moon.
  const floor=this.night*((this.profile?.post===0?1.82:.9)-overcast*.12);
  const grey=(sum[0]*.3+sum[1]*.55+sum[2]*.15);this.skyLight=sum.map((v,i)=>(v*.62+grey*.38)/weight*SKY_LIGHT+MOONLIGHT[i]!*floor) as Rgb;
  // By day the sky is bluer and the sun warmer than their own pictures give them: shade is cool beside sunlit ground, as a camera sees it. Under cloud both are grey, and a low
  // sun leaves shade blue enough as it is.
  const day=(1-this.night)*(1-overcast)*Math.min(1,Math.max(0,sun.y/.5));
  this.skyLight[0]*=1-.24*day;this.skyLight[1]*=1-.11*day;this.skyLight[2]*=1+.13*day;
  this.sunLight[0]*=1+.06*day;this.sunLight[2]*=1-.06*day;
  for(let k=0;k<3;k++)this.haze[k]=this.haze[k]!*.74+this.zenith[k]!*.26;
  const back=snowy?[.62,.66,.72]:[.13,.125,.085],high=Math.max(0,sun.y);this.groundLight=back.map((k,i)=>k*(this.skyLight[i]!+this.sunLight[i]!*high)) as Rgb;
 }
 /** A reflection cube that matches the sky (lit sky above, dim haze below), rebuilt when the sun moves: every few
  * seconds in the day and night cycle. So it is worked out a slice at a time and written into the texture already in
  * use; a new texture, which makes every material look its shader up again, is made and returned only when asked for. */
 environment(size:number,force=false):RawCubeTexture|null{
  const s=this.sunDir,moved=Math.abs(this.lastEnv.x-s.x)+Math.abs(this.lastEnv.y-s.y)+Math.abs(this.lastEnv.z-s.z)+Math.abs(this.lastEnvOvercast-this.lastOvercast)*.25;
  if(force||!this.environmentJob){if(!force&&moved<0.02)return null;this.lastEnv.copyFrom(s);this.lastEnvOvercast=this.lastOvercast;this.environmentJob=this.buildEnvironment(size,s.clone(),force?null:this.environmentTexture);}
  let step=this.environmentJob.next();while(force&&!step.done)step=this.environmentJob.next();
  if(!step.done)return null;this.environmentJob=null;return step.value;
 }
 /** After a leap in time (a restored drive, night switched on) the reflections follow at once instead of over the next second. */
 leapEnvironment(size:number):void{this.environmentJob=null;this.lastEnv.set(0,-2,0);for(let i=0;i<200;i++){this.environment(size);if(!this.environmentJob)return;}}
 private *buildEnvironment(size:number,s:Vector3,used:RawCubeTexture|null):Generator<void,RawCubeTexture|null,void>{
  const faces:Uint16Array[]=[],plain:Float32Array[]=[],v={x:0,y:0,z:0},c:Rgb=[0,0,0],opaque=ToHalfFloat(1);
  const point=(x:number,y:number,z:number)=>{const len=Math.hypot(x,y,z);v.x=x/len;v.y=y/len;v.z=z/len;};
  const dirs:((u:number,v:number)=>void)[]=[(u,v)=>point(1,-v,-u),(u,v)=>point(-1,-v,u),(u,v)=>point(u,1,v),(u,v)=>point(u,-1,-v),(u,v)=>point(u,-v,1),(u,v)=>point(-u,-v,-1)];
  const overcast=Math.max(0,this.lastOvercast),cloud=(1-overcast)*.5,sample=skySampler(s,1,overcast);
  for(const dir of dirs){const half=new Uint16Array(size*size*4),real=new Float32Array(size*size*4);for(let y=0;y<size;y++){if(y&&y%16===0)yield;for(let x=0;x<size;x++){dir((x+.5)/size*2-1,(y+.5)/size*2-1);sample(v,c);
   // What a car or a wet road mirrors is not a bare sky: clouds above, and a dark uneven line of trees and hills all round.
   const around=Math.atan2(v.z,v.x),puff=Math.max(0,Math.sin(around*3+v.y*9)*Math.sin(around*5-v.y*13+1.7)*Math.sin(v.y*17+around)*1.8)*Math.min(1,Math.max(0,(v.y-.12)*5))*cloud;
   for(let k=0;k<3;k++)c[k]=(c[k]!*SKY_LIGHT+this.night*this.skyLight[k]!*1.05)*(1-puff)+(this.sunLight[k]!*.34+this.skyLight[k]!*.5)*puff;
   const line=.045+.03*Math.sin(around*2+.6)+.018*Math.sin(around*7)+.012*Math.sin(around*19+1),land=Math.min(1,Math.max(0,(line-v.y)/.035)),floor=Math.min(1,Math.max(0,(.01-v.y)/.12));
   for(let k=0;k<3;k++){const trees=this.haze[k]!*.3+(this.snowy?.3:.03)*(this.skyLight[k]!+this.sunLight[k]!*.3),below=this.groundLight[k]!;c[k]=c[k]!*(1-land)+(trees*(1-floor)+below*floor)*land;}
   const i=(y*size+x)*4;for(let k=0;k<3;k++){const value=Math.min(40,c[k]!);real[i+k]=value;half[i+k]=ToHalfFloat(value);}half[i+3]=opaque;real[i+3]=1;}}faces.push(half);plain.push(real);yield;}
  // The smooth light of the whole sky, worked out from the same picture instead of read back from the graphics card.
  const irradiance=CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({size,right:plain[0]!,left:plain[1]!,up:plain[2]!,down:plain[3]!,front:plain[4]!,back:plain[5]!,format:Constants.TEXTUREFORMAT_RGBA,type:Constants.TEXTURETYPE_FLOAT,gammaSpace:false},16);yield;
  if(used?.getInternalTexture()&&used.getSize().width===size){used.update(faces,Constants.TEXTUREFORMAT_RGBA,Constants.TEXTURETYPE_HALF_FLOAT,false);used.sphericalPolynomial=irradiance;return null;}
  const env=new RawCubeTexture(this.scene,faces,size,Constants.TEXTUREFORMAT_RGBA,Constants.TEXTURETYPE_HALF_FLOAT,true,false,Texture.TRILINEAR_SAMPLINGMODE);env.coordinatesMode=Texture.CUBIC_MODE;env.gammaSpace=false;
  env.sphericalPolynomial=irradiance;this.environmentTexture=env;return env;
 }
 dispose(){if(this.beforeRender)this.scene.onBeforeRenderObservable.remove(this.beforeRender);this.target?.dispose();this.layer?.dispose();this.farTerrain.dispose();this.farCamera.dispose();this.cloudPicture?.dispose();this.cloudSky?.dispose();this.skyOver?.dispose();this.sky.dispose();this.dome.dispose();}
}
