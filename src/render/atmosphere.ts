import '@babylonjs/core/Materials/Textures/baseTexture.polynomial';
import {CubeMapToSphericalPolynomialTools} from '@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {DynamicTexture} from '@babylonjs/core/Materials/Textures/dynamicTexture';
import {RenderTargetTexture} from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import {RawCubeTexture} from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {Layer} from '@babylonjs/core/Layers/layer';
import '@babylonjs/core/Layers/layerSceneComponent';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {Engine} from '@babylonjs/core/Engines/engine';
import {Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import {Color3,Color4} from '@babylonjs/core/Maths/math.color';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Scene} from '@babylonjs/core/scene';
import type {Observer} from '@babylonjs/core/Misc/observable';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {daylight,horizonHaze,skyRadiance,sunLight,type Rgb,type Vec3Like} from './sky-model';
import {FarTerrain,type FarSeason} from './far-terrain';
import type {QualityProfile} from './quality';
import type {WorldRoute} from '../world/route';

/** Layer bit for the far view (sky, clouds, sun, distant mountains), drawn by its own camera. */
export const FAR_LAYER=0x10000000;
export const NEAR_LAYERS=0x0fffffff;
/** Sky radiance to display brightness for the sky dome (the scene grade then applies to it like everything else). */
const SKY_GAIN=1.6;
/** Cloud cover is painted again in steps this fine (1/n): with 1/40 whole banks of cloud came and went at once as the weather turned. */
const CLOUD_STEPS=400;

export interface AtmosphereState {sun:Vec3Like;overcast:number;fog:number;rain:number;timeS:number;season:FarSeason;
 /** Where the camera's far land is centred, in route-frame metres (the player car). */
 focus?:{x:number;z:number}}

/** Tileable value-noise field for the clouds (computed once, 0..1). */
function cloudField(size:number):Float32Array{
 const lattice=(p:number,seed:number)=>{const n=new Float32Array(p*p);let s=seed;for(let i=0;i<n.length;i++){s=(s*1664525+1013904223)>>>0;n[i]=s/4294967296;}return n;};
 const octaves=[[4,0.5],[8,0.26],[16,0.14],[32,0.07],[64,0.03]] as const,tables=octaves.map(([p],i)=>lattice(p,977+i*131)),field=new Float32Array(size*size);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  let v=0;
  octaves.forEach(([p,w],o)=>{const t=tables[o]!,fx=x/size*p,fy=y/size*p,ix=Math.floor(fx),iy=Math.floor(fy),u=fx-ix,q=fy-iy,uu=u*u*(3-2*u),qq=q*q*(3-2*q);
   const at=(a:number,b:number)=>t[((b%p+p)%p)*p+((a%p+p)%p)]!;
   v+=w*((at(ix,iy)*(1-uu)+at(ix+1,iy)*uu)*(1-qq)+(at(ix,iy+1)*(1-uu)+at(ix+1,iy+1)*uu)*qq);});
  field[y*size+x]=v;
 }
 return field;
}
/** Cloud cover from the field: `threshold` sets how much sky they cover (lower = more cloud). */
export function paintClouds(texture:DynamicTexture,field:Float32Array,size:number,threshold:number){
 const ctx=texture.getContext() as unknown as CanvasRenderingContext2D,img=ctx.createImageData(size,size),data=img.data;
 for(let k=0;k<field.length;k++){
  const v=field[k]!,i=k*4,cover=Math.min(1,Math.max(0,(v-threshold)*4.2)),shade=Math.min(1,0.8+(v-threshold)*0.9);
  data[i]=data[i+1]=Math.round(shade*255);data[i+2]=Math.round(Math.min(1,shade*1.02)*255);data[i+3]=Math.round(Math.pow(cover,0.75)*255);
 }
 ctx.putImageData(img,0,0);texture.update(false);
}
function paintSun(texture:DynamicTexture,size:number){
 const ctx=texture.getContext() as unknown as CanvasRenderingContext2D,img=ctx.createImageData(size,size),data=img.data,c=(size-1)/2;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const r=Math.hypot(x-c,y-c)/c,disc=r<0.12?1:Math.max(0,1-(r-0.12)/0.02),glow=Math.max(0,1-r)**3*0.35,i=(y*size+x)*4,a=Math.min(1,disc+glow);
  data[i]=255;data[i+1]=Math.round(255*(0.94+0.06*disc));data[i+2]=Math.round(255*(0.8+0.2*disc));data[i+3]=Math.round(a*255);}
 ctx.putImageData(img,0,0);texture.update(false);
}

/**
 * Sky, clouds, sun and the distant land. Everything far is drawn by a second camera into a
 * background image (its own near and far planes, so mountains 60 km away keep a sharp depth
 * buffer) and the near scene is drawn over it. Colours come from sky-model, so the haze the
 * mountains fade into, the sun and sky light and the reflections all agree.
 */
export class Atmosphere {
 readonly sky:Mesh;readonly clouds:Mesh;readonly sun:Mesh;readonly farTerrain:FarTerrain;
 private readonly skyMaterial:StandardMaterial;private readonly cloudMaterial:StandardMaterial;private readonly sunMaterial:StandardMaterial;
 private readonly farCamera:FreeCamera;private target:RenderTargetTexture|null=null;private layer:Layer|null=null;
 private readonly cloudTexture:DynamicTexture;private readonly sunTexture:DynamicTexture;
 private profile:QualityProfile|null=null;private sunDir=new Vector3(0,1,0);private lastSky=new Vector3(0,-2,0);private lastOvercast=-1;private lastEnv=new Vector3(0,-2,0);private environmentJob:Generator<void,RawCubeTexture|null,void>|null=null;private environmentTexture:RawCubeTexture|null=null;
 private beforeRender:Observer<Scene>|null=null;
 /** Local east-up-north at the player in the route frame: the sky, clouds and sun are drawn in it (src/world/race-vertical.ts). */
 private orientation=Quaternion.Identity();private up=Vector3.Up();
 private farRevision=-1;private scale=1;private snowy=false;
 private saved={mode:0,density:0,colour:new Color3()};
 haze:Rgb=[0.5,0.55,0.6];sunColour:Rgb=[1,1,1];sunIntensity=2.5;zenith:Rgb=[0.1,0.2,0.4];
 private fogDensity=1/70000;private cloudOffset=0;private cloudNoise:Float32Array;private cloudThreshold=-1;
 constructor(private readonly scene:Scene,private readonly parent:TransformNode,route:WorldRoute){
  this.sky=MeshBuilder.CreateSphere('atmospheric-sky',{diameter:2,segments:40,sideOrientation:1},scene);
  const sm=new StandardMaterial('sky-gradient',scene);sm.disableLighting=true;sm.emissiveColor=Color3.White();sm.backFaceCulling=false;this.skyMaterial=sm;
  this.sky.material=sm;this.sky.isPickable=false;this.sky.infiniteDistance=true;this.sky.applyFog=false;this.sky.hasVertexAlpha=false;
  this.cloudTexture=new DynamicTexture('cloud-cover',{width:256,height:256},scene,true);this.cloudTexture.wrapU=this.cloudTexture.wrapV=Texture.WRAP_ADDRESSMODE;this.cloudTexture.hasAlpha=true;this.cloudNoise=cloudField(256);
  this.clouds=MeshBuilder.CreateGround('cloud-layer',{width:90000,height:90000,subdivisions:8},scene);
  const cm=new StandardMaterial('cloud-layer',scene);cm.disableLighting=true;cm.diffuseColor=Color3.Black();cm.emissiveTexture=this.cloudTexture;cm.opacityTexture=this.cloudTexture;cm.backFaceCulling=false;cm.alpha=0.999;this.cloudMaterial=cm;
  this.cloudTexture.uScale=this.cloudTexture.vScale=7;this.clouds.material=cm;this.clouds.isPickable=false;
  this.sunTexture=new DynamicTexture('sun-disc',{width:128,height:128},scene,true);this.sunTexture.hasAlpha=true;paintSun(this.sunTexture,128);
  this.sun=MeshBuilder.CreatePlane('sun-disc',{size:1},scene);this.sun.billboardMode=7;
  const sun=new StandardMaterial('sun-disc',scene);sun.disableLighting=true;sun.emissiveTexture=this.sunTexture;sun.opacityTexture=this.sunTexture;sun.diffuseColor=Color3.Black();sun.alphaMode=Engine.ALPHA_ADD;sun.backFaceCulling=false;this.sunMaterial=sun;
  this.sun.material=sun;this.sun.isPickable=false;this.sun.applyFog=false;
  this.farCamera=new FreeCamera('far-view-camera',Vector3.Zero(),scene,false);this.farCamera.minZ=150;this.farCamera.maxZ=170000;this.farCamera.layerMask=FAR_LAYER;
  this.farTerrain=new FarTerrain(scene,parent,route,FAR_LAYER,NEAR_LAYERS);
  this.beforeRender=scene.onBeforeRenderObservable.add(()=>this.syncFarCamera());
  // The far land's depth-only copy must draw before the near opaque meshes (the sea plane in
  // particular), or its depth arrives after their colour. Others keep their submission order.
  const first=(m:{getMesh():{metadata?:unknown}})=>(m.getMesh().metadata as {farOccluder?:boolean}|null)?.farOccluder?0:1;
  scene.setRenderingOrder(0,(a,b)=>first(a)-first(b));
 }
 get farEnabled(){return !!this.target;}
 /** The share of the screen's resolution the near scene is drawn at when it is upscaled (post.ts); the far view stays in step. */
 setScale(scale:number){if(scale===this.scale)return;this.scale=scale;if(this.target&&this.profile)this.target.resize({ratio:this.profile.farView*scale});}
 setQuality(profile:QualityProfile){
  this.profile=profile;const far=profile.farView>0;
  for(const m of [this.sky,this.clouds,this.sun])m.layerMask=far?FAR_LAYER:NEAR_LAYERS;
  this.clouds.setEnabled(profile.clouds);
  this.target?.dispose();this.target=null;this.layer?.dispose();this.layer=null;
  if(far){
   const rtt=new RenderTargetTexture('far-view',{ratio:profile.farView*this.scale},this.scene,false,true);rtt.activeCamera=this.farCamera;
   // It is drawn smaller than the screen: without smoothing, every ridge against the sky climbs in steps.
   if(this.scene.getEngine().getCaps().maxMSAASamples>=4)rtt.samples=4;
   rtt.renderList=this.farMeshes();rtt.clearColor=new Color4(0.5,0.55,0.6,1);
   rtt.onBeforeRenderObservable.add(()=>this.useFarFog());rtt.onAfterRenderObservable.add(()=>this.restoreFog());
   this.scene.customRenderTargets.push(rtt);this.target=rtt;
   const layer=new Layer('far-view-background',null,this.scene,true);layer.texture=rtt;layer.layerMask=NEAR_LAYERS;this.layer=layer;
  }
 }
 /**
  * What the far view draws. The list is only replaced when a tile comes or goes: Babylon's own
  * renderListPredicate empties and refills it every frame, which marks the lighting of every mesh
  * in the scene as changed and makes each one look its shader up again.
  */
 private farMeshes():AbstractMesh[]{this.farRevision=this.farTerrain.revision;return [this.sky,this.clouds,this.sun,...this.farTerrain.meshes];}
 private syncFarCamera(){
  if(this.target&&this.farRevision!==this.farTerrain.revision)this.target.renderList=this.farMeshes();
  const cam=this.scene.activeCamera;if(!cam||cam===this.farCamera)return;
  // Without a far view the dome is drawn in the near view, and still has to be sized: left at 1 m it surrounds the camera and hides everything.
  if(!this.target){this.place(cam.globalPosition);return;}
  const pos=cam.globalPosition,fwd=cam.getDirection(Vector3.Forward()),up=cam.getDirection(Vector3.Up());
  this.farCamera.position.copyFrom(pos);this.farCamera.upVector.copyFrom(up);this.farCamera.setTarget(pos.add(fwd));this.farCamera.fov=cam.fov;this.farCamera.fovMode=cam.fovMode;
  this.place(pos);
 }
 /** Sky, clouds and sun follow the camera. */
 private place(pos:Vector3){
  const r=this.target?150000:(this.scene.activeCamera?.maxZ??6000)*0.92;this.sky.scaling.setAll(r);
  this.clouds.position.set(pos.x+this.up.x*2600,pos.y+this.up.y*2600,pos.z+this.up.z*2600);
  // The clouds stand over the route, not over the camera's scene position: that one jumps back whenever the floating origin moves (every 2 km or so).
  const period=90000/7,x=pos.x-this.parent.position.x,z=pos.z-this.parent.position.z;this.cloudTexture.uOffset=(x/period+this.cloudOffset)%1;this.cloudTexture.vOffset=(z/period+this.cloudOffset*0.4)%1;
  const d=this.target?120000:r*0.9,s=this.sunDir.applyRotationQuaternion(this.orientation);this.sun.position.set(pos.x+s.x*d,pos.y+s.y*d,pos.z+s.z*d);this.sun.scaling.setAll(d*0.075);
 }
 private useFarFog(){const s=this.scene;this.saved.mode=s.fogMode;this.saved.density=s.fogDensity;this.saved.colour.copyFrom(s.fogColor);s.fogMode=Scene.FOGMODE_EXP;s.fogDensity=this.fogDensity;}
 private restoreFog(){const s=this.scene;s.fogMode=this.saved.mode;s.fogDensity=this.saved.density;s.fogColor.copyFrom(this.saved.colour);}
 /** Haze density per metre for the far view (and the near view when it is on). */
 get hazeDensity(){return this.fogDensity;}
 /** Turns the sky dome and cloud layer from the frame's axes onto the local axes at the player. */
 setOrientation(rotation:Quaternion){this.orientation.copyFrom(rotation);this.up=Vector3.Up().applyRotationQuaternion(rotation);this.sky.rotationQuaternion=rotation.clone();this.clouds.rotationQuaternion=rotation.clone();}
 update(state:AtmosphereState){
  const sun=state.sun;this.sunDir.set(sun.x,sun.y,sun.z);
  // Snow all round is bright from below: the reflections have to be worked out again when it comes or goes.
  const snowy=state.season==='christmas';if(snowy!==this.snowy){this.snowy=snowy;this.lastEnv.set(0,-2,0);}
  const overcast=Math.min(1,state.overcast),turbidity=1+state.fog*2+state.rain;
  this.haze=horizonHaze(sun,turbidity,overcast);const light=sunLight(sun,turbidity,overcast);this.sunColour=light.colour;this.sunIntensity=light.intensity;
  this.zenith=skyRadiance({x:0,y:1,z:0},sun,turbidity,overcast);
  this.fogDensity=1/70000+state.fog*0.0011+state.rain*0.00012+overcast*0.000015;
  this.cloudOffset=(state.timeS*0.0009)%1000;
  const moved=Math.abs(this.lastSky.x-sun.x)+Math.abs(this.lastSky.y-sun.y)+Math.abs(this.lastSky.z-sun.z);
  if(moved>0.003||Math.abs(this.lastOvercast-overcast)>0.02){this.lastSky.set(sun.x,sun.y,sun.z);this.lastOvercast=overcast;this.paintSky(sun,turbidity,overcast);}
  // Clouds: lit by the sun's colour above a sky-tinted base; more and darker in bad weather.
  const threshold=Math.round((0.58-overcast*0.22)*CLOUD_STEPS)/CLOUD_STEPS;if(threshold!==this.cloudThreshold){this.cloudThreshold=threshold;paintClouds(this.cloudTexture,this.cloudNoise,256,threshold);}
  const day=daylight(sun.y),lit=[0,1,2].map(i=>Math.pow(Math.min(1,(this.sunColour[i]!*Math.min(1,this.sunIntensity/2.4)*0.85+this.haze[i]!*0.35)*(1-overcast*0.4)*(0.2+0.8*day)+0.01),1/2.2));
  this.cloudMaterial.emissiveColor.set(lit[0]!,lit[1]!,lit[2]!);this.cloudMaterial.alpha=Math.min(1,0.85+overcast*0.15)*(0.3+0.7*Math.min(1,day*1.5+0.2));
  this.sunMaterial.emissiveColor.set(this.sunColour[0]*3,this.sunColour[1]*3,this.sunColour[2]*3);this.sun.setEnabled(sun.y>-0.03&&overcast<0.85);
  this.sunMaterial.alpha=1-overcast;
  const haze=new Color3(this.haze[0],this.haze[1],this.haze[2]);if(this.target)this.target.clearColor.set(haze.r,haze.g,haze.b,1);
  this.scene.clearColor.set(haze.r,haze.g,haze.b,1);
  this.farTerrain.update(this.profile&&this.profile.farView>0?this.profile.farTerrainStep:0,state.season,state.focus);
 }
 private paintSky(sun:Vec3Like,turbidity:number,overcast:number){
  const pos=this.sky.getVerticesData(VertexBuffer.PositionKind);if(!pos)return;const colours=new Float32Array(pos.length/3*4);
  for(let i=0,j=0;i<pos.length;i+=3,j+=4){const len=Math.hypot(pos[i]!,pos[i+1]!,pos[i+2]!)||1,c=skyRadiance({x:pos[i]!/len,y:pos[i+1]!/len,z:pos[i+2]!/len},sun,turbidity,overcast);colours[j]=Math.pow(Math.min(1,c[0]*SKY_GAIN),1/2.2);colours[j+1]=Math.pow(Math.min(1,c[1]*SKY_GAIN),1/2.2);colours[j+2]=Math.pow(Math.min(1,c[2]*SKY_GAIN),1/2.2);colours[j+3]=1;}
  this.sky.setVerticesData(VertexBuffer.ColorKind,colours,true);
 }
 /** A reflection cube that matches the sky (lit sky above, dim haze below), rebuilt when the sun moves: every few
  * seconds in the day and night cycle. So it is worked out a slice at a time and written into the texture already in
  * use; a new texture, which makes every material look its shader up again, is made and returned only when asked for. */
 environment(size:number,force=false):RawCubeTexture|null{
  const s=this.sunDir,moved=Math.abs(this.lastEnv.x-s.x)+Math.abs(this.lastEnv.y-s.y)+Math.abs(this.lastEnv.z-s.z);
  if(force||!this.environmentJob){if(!force&&moved<0.02)return null;this.lastEnv.copyFrom(s);this.environmentJob=this.buildEnvironment(size,s.clone(),force?null:this.environmentTexture);}
  let step=this.environmentJob.next();while(force&&!step.done)step=this.environmentJob.next();
  if(!step.done)return null;this.environmentJob=null;return step.value;
 }
 private *buildEnvironment(size:number,s:Vector3,used:RawCubeTexture|null):Generator<void,RawCubeTexture|null,void>{
  const faces:Uint8Array[]=[],dirs:((u:number,v:number)=>[number,number,number])[]=[(u,v)=>[1,-v,-u],(u,v)=>[-1,-v,u],(u,v)=>[u,1,v],(u,v)=>[u,-1,-v],(u,v)=>[u,-v,1],(u,v)=>[-u,-v,-1]];
  const ground=this.snowy?[0.42,0.46,0.53]:[0.05,0.06,0.04];
  for(const dir of dirs){const bytes=new Uint8Array(size*size*4);for(let y=0;y<size;y++){if(y&&y%16===0)yield;for(let x=0;x<size;x++){const d=dir((x+0.5)/size*2-1,(y+0.5)/size*2-1),len=Math.hypot(...d),v={x:d[0]/len,y:d[1]/len,z:d[2]/len};
   let c=skyRadiance(v,s,1,this.lastOvercast>0?this.lastOvercast:0);if(v.y<0){const t=Math.min(1,-v.y*4),g=ground.map((k,i)=>k*(0.3+this.sunIntensity*0.25)*(0.6+0.4*this.sunColour[i]!));c=c.map((k,i)=>k*(1-t)+g[i]!*t) as Rgb;}
   const i=(y*size+x)*4;for(let k=0;k<3;k++)bytes[i+k]=Math.round(Math.min(1,Math.pow(Math.min(1,c[k]!*1.15),1/2.2))*255);bytes[i+3]=255;}}faces.push(bytes);yield;}
  if(used?.getInternalTexture()&&used.getSize().width===size){
   const [right,left,up,down,front,back]=faces as [Uint8Array,Uint8Array,Uint8Array,Uint8Array,Uint8Array,Uint8Array],format=Engine.TEXTUREFORMAT_RGBA,type=Engine.TEXTURETYPE_UNSIGNED_BYTE;
   const irradiance=CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({size,right,left,up,down,front,back,format,type,gammaSpace:true},16);yield;
   used.update(faces,format,type,false);used.sphericalPolynomial=irradiance;return null;
  }
  const env=new RawCubeTexture(this.scene,faces,size,Engine.TEXTUREFORMAT_RGBA,Engine.TEXTURETYPE_UNSIGNED_BYTE,true,false,Texture.TRILINEAR_SAMPLINGMODE);env.coordinatesMode=Texture.CUBIC_MODE;env.gammaSpace=true;this.environmentTexture=env;return env;
 }
 dispose(){if(this.beforeRender)this.scene.onBeforeRenderObservable.remove(this.beforeRender);this.target?.dispose();this.layer?.dispose();this.farTerrain.dispose();this.farCamera.dispose();for(const m of [this.sky,this.clouds,this.sun])m.dispose();for(const m of [this.skyMaterial,this.cloudMaterial,this.sunMaterial])m.dispose();this.cloudTexture.dispose();this.sunTexture.dispose();}
}
