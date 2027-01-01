/**
 * What the water mirrors: a small picture of the sky, the clouds and the mountains.
 *
 * The far view (atmosphere.ts) is a picture of all that already, and a ray that water throws back runs up as steeply as
 * the look went down. So the far view is copied each frame at half its size, with smaller and smaller versions of
 * itself for rough water, and a pixel of water looks its ray up in it by direction. That costs one quad, and no part of
 * the land is drawn twice. Rays that leave the picture get the hour's sky from numbers (look/water.ts).
 *
 * The trees and houses on the far bank are not in the far view, and it looks from the eye, where a mirror looks from as
 * far below the water as the eye is above it. So from High up, while there is water near and in view, the shores are drawn
 * over the copy from down there. The camera keeps the way the main one looks: a ray is still looked up by direction alone.
 * From below, the ground on this side shows its back, which is not drawn, so nothing has to be cut off at the water.
 *
 * The far view itself holds water too. It reads the copy of the frame before, with the axes of that frame.
 */
import {Constants} from '@babylonjs/core/Engines/constants';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {Layer} from '@babylonjs/core/Layers/layer';
import '@babylonjs/core/Layers/layerSceneComponent';
import {RenderTargetTexture} from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {Observer} from '@babylonjs/core/Misc/observable';
import type {Scene} from '@babylonjs/core/scene';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Camera} from '@babylonjs/core/Cameras/camera';
import {NEAR_LAYERS} from './atmosphere';
import {SceneWater,type PictureView} from './look/water';
import type {WaterLevels} from './water-levels';

/** Share of the far view's size, by look level; none below Medium. */
const SHARE:readonly number[]=[0,0,.4,.5,.5,.6];
/** From High up the picture includes the near shore. */
const SHORES_FROM=3;
const aligned=(a:PictureView['ahead'],b:Vector3)=>a.x*b.x+a.y*b.y+a.z*b.z;
/** What stands on a shore: ground, the trees and buildings beyond the nearest ones, bridges. */
const ON_SHORE=/^(streamed-(?:(?:terrain|structure|road)-|building-(?!detail-))|forest-far|land-(cards|things)-)/;
/** Shores further off than this are taken as the far view has them, metres. */
const SHORE_REACH_M=2600;
/** A layer of its own for the copy, so that no other camera is asked for it. */
const PICTURE_LAYER=0x20000000;

export class WaterPicture {
 private picture:RenderTargetTexture|null=null;private back:Layer|null=null;private readonly camera:FreeCamera;private readonly water:SceneWater;private readonly before:Observer<Scene>|null;private next:PictureView|null=null;private source:RenderTargetTexture|null=null;private sized='';private share=0;private detail=0;
 private readonly shore=new Set<AbstractMesh>();private readonly watch:(()=>void)[]=[];private readonly near:AbstractMesh[]=[];private readonly drawn:AbstractMesh[]=[];private drawing=false;
 constructor(private readonly scene:Scene,private readonly root:TransformNode,private readonly levels:WaterLevels|null){
  this.water=SceneWater.of(scene);this.camera=new FreeCamera('water-picture-camera',Vector3.Zero(),scene,false);this.camera.layerMask=PICTURE_LAYER|NEAR_LAYERS;this.camera.minZ=2;
  if(levels){
   for(const mesh of scene.meshes)if(ON_SHORE.test(mesh.name))this.shore.add(mesh);
   const come=scene.onNewMeshAddedObservable.add(mesh=>{if(ON_SHORE.test(mesh.name)&&!mesh.isDisposed()){this.shore.add(mesh);this.invalidateShore();}}),go=scene.onMeshRemovedObservable.add(mesh=>{if(this.shore.delete(mesh))this.invalidateShore();});
   this.watch.push(()=>scene.onNewMeshAddedObservable.remove(come),()=>scene.onMeshRemovedObservable.remove(go));
  }
  this.before=scene.onBeforeRenderObservable.add(()=>this.aim());
 }
 /** `far` is the far view where it holds real light. Call it after the far view was made anew, so that the copy is drawn after it. */
 setQuality(detail:number,far:RenderTargetTexture|null):void{
  this.water.detail=detail;this.detail=detail;this.drop();this.invalidateShore();this.share=SHARE[Math.max(0,Math.min(5,Math.round(detail)))]!;if(!far||!this.share)return;
  this.source=far;const {width,height}=this.size(),{scene}=this;
  const picture=new RenderTargetTexture('water-picture',{width,height},scene,{generateMipMaps:true,type:Constants.TEXTURETYPE_HALF_FLOAT,samplingMode:Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,generateDepthBuffer:detail>=SHORES_FROM,doNotChangeAspectRatio:true});
  picture.activeCamera=this.camera;/* The list itself stays empty: Babylon marks every mesh in the scene as changed when a list fills or empties. */picture.renderList=[];picture.refreshRate=2;picture.getCustomRenderList=()=>this.inView();picture.wrapU=picture.wrapV=Constants.TEXTURE_CLAMP_ADDRESSMODE;
  picture.onBeforeRenderObservable.add(()=>this.water.hidePicture(true));
  picture.onAfterRenderObservable.add(()=>this.water.hidePicture(false));
  picture.onAfterUnbindObservable.add(()=>{if(this.next)this.water.showPicture(picture,this.next);});
  const back=new Layer('water-picture-back',null,scene,true);back.texture=far;back.layerMask=PICTURE_LAYER;back.renderTargetTextures.push(picture);back.renderOnlyInRenderTargetTextures=true;back.alphaBlendingMode=Constants.ALPHA_DISABLE;
  scene.customRenderTargets.push(picture);this.picture=picture;this.back=back;this.sized=`${width}x${height}`;
 }
 private size():{width:number;height:number}{const s=this.source!.getSize(),of=(v:number)=>Math.max(16,Math.round(v*this.share));return {width:of(s.width),height:of(s.height)};}
 /** The way the main camera looks this frame. */
 private readonly lastEye=Vector3.Zero();
 private aim():void{
  const picture=this.picture,camera=this.scene.activeCamera;if(!picture||!camera||camera===this.camera)return;
  const {width,height}=this.size(),sized=`${width}x${height}`;if(sized!==this.sized){this.sized=sized;picture.resize({width,height});}
  const engine=this.scene.getEngine(),high=Math.tan(camera.fov/2),wide=high*engine.getAspectRatio(camera);
  const previous=this.next,hadShore=this.drawing;
  this.stand(camera);
  const ahead=camera.getDirection(Vector3.Forward()),up=camera.getDirection(Vector3.Up());
  // Waves still animate every frame. Reuse the previous blurred picture for
  // one frame during steady travel. Refresh immediately on head turns, rolls,
  // large steps, zooms, first sight of a shore and warmup.
  if(!previous||this.rehearsing||hadShore!==this.drawing||
     Vector3.DistanceSquared(camera.globalPosition,this.lastEye)>1||
     aligned(previous.ahead,ahead)<.99996||aligned(previous.up,up)<.99996||
     Math.abs(previous.wide-wide)>.005||Math.abs(previous.high-high)>.005)picture.resetRefreshCounter();
  this.lastEye.copyFrom(camera.globalPosition);
  this.next={right:camera.getDirection(Vector3.Right()),up,ahead,wide,high,pixels:height/(2*high)};
 }
 /** Puts the camera as far below the nearest water as the eye is above it, and lists the shores it sees; or leaves the copy as it is. */
 private stand(camera:Camera):void{
  const {water:{up},root,scene}=this,eye=camera.globalPosition,o=root.position,ahead=camera.getDirection(Vector3.Forward());
  let level=this.detail>=SHORES_FROM&&this.levels?this.levels.look({x:eye.x-o.x,y:eye.y-o.y,z:eye.z-o.z},ahead,up,this.clock()):null;
  if(level===null&&this.rehearsing&&this.detail>=SHORES_FROM)level=(eye.x-o.x)*up.x+(eye.y-o.y)*up.y+(eye.z-o.z)*up.z-1;
  const wasDrawing=this.drawing;this.drawing=level!==null;if(level===null){this.camera.position.copyFrom(eye);return;}
  const down=2*(eye.x*up.x+eye.y*up.y+eye.z*up.z-(o.x*up.x+o.y*up.y+o.z*up.z)-level),c=this.camera;
  c.position.set(eye.x-up.x*down,eye.y-up.y*down,eye.z-up.z*down);c.upVector.copyFrom(camera.getDirection(Vector3.Up()));c.setTarget(c.position.add(ahead));c.fov=camera.fov;c.fovMode=camera.fovMode;c.maxZ=SHORE_REACH_M+400;
  if(!wasDrawing||scene.getFrameId()-this.listed>20||Math.hypot(eye.x-this.listEye.x,eye.z-this.listEye.z)>100){
   this.listed=scene.getFrameId();this.listEye.copyFrom(eye);const {near}=this;near.length=0;
   // Staged meshes enter the scene disabled and can become visible after
   // this list is built. Actual drawing still checks their enabled state.
   for(const mesh of this.shore){const ball=mesh.getBoundingInfo().boundingSphere;if(mesh.hasThinInstances||Math.hypot(ball.centerWorld.x-eye.x,ball.centerWorld.z-eye.z)-ball.radiusWorld<SHORE_REACH_M)near.push(mesh);}
  }
 }
 /** The shores that the camera down there has before it. */
 private inView():AbstractMesh[]{
  const {near,drawn}=this,planes=this.scene.frustumPlanes;drawn.length=0;if(!this.drawing)return drawn;
  for(const mesh of near){if(mesh.isDisposed()||!mesh.isEnabled()||!mesh.isVisible)continue;if(mesh.hasThinInstances||mesh.alwaysSelectAsActiveMesh){drawn.push(mesh);continue;}mesh.computeWorldMatrix();if(mesh.isInFrustum(planes))drawn.push(mesh);}
  return drawn;
 }
 /** While the drive is being made ready the shores are drawn without any water in view: the graphics card then builds what the first lake would else make it stop for. */rehearsing=false;
 private listed=-99;private readonly listEye=Vector3.Zero();
 private invalidateShore():void{this.listed=-99;this.picture?.resetRefreshCounter();}
 private clock():number{return performance.now()/1000;}
 private drop():void{
  this.water.showPicture(null,null);const {picture}=this;if(!picture)return;this.picture=null;this.next=null;this.source=null;if(this.back){/* A layer throws its texture away with itself: the far view is not ours. */this.back.texture=null;this.back.dispose();this.back=null;}
  const at=this.scene.customRenderTargets.indexOf(picture);if(at>=0)this.scene.customRenderTargets.splice(at,1);picture.dispose();
 }
 dispose():void{this.scene.onBeforeRenderObservable.remove(this.before);for(const stop of this.watch)stop();this.drop();this.camera.dispose();}
}
