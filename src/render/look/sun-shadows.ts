import {trials as pack} from '../../trials/pack-6';
/**
 * The sun's shadows: cars, trees, buildings, bridges, barriers and signs cast them, in slices that get coarser with
 * distance (cascades). Before, only cars did, so nothing else stood on the ground it was on.
 *
 * The scenery's part of the list is chosen by distance as the camera moves, since every caster is drawn once a slice.
 */
import {CascadedShadowGenerator} from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator';
import {ShadowGenerator} from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type {DirectionalLight} from '@babylonjs/core/Lights/directionalLight';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import type {Vector3} from '@babylonjs/core/Maths/math.vector';
import {leaveOut} from '../pass-lists';

/** Slices, texels a slice, how far shadows reach and how far off scenery still casts, metres, by look level. */
export const SHADOW_LEVELS:readonly ({readonly slices:number;readonly texels:number;readonly reachM:number;readonly quality:number}|null)[]=[
 null,
 {slices:2,texels:1024,reachM:70,quality:ShadowGenerator.QUALITY_LOW},
 {slices:2,texels:2048,reachM:140,quality:ShadowGenerator.QUALITY_LOW},
 {slices:3,texels:2048,reachM:260,quality:ShadowGenerator.QUALITY_MEDIUM},
 {slices:4,texels:2048,reachM:480,quality:ShadowGenerator.QUALITY_MEDIUM},
 {slices:4,texels:3072,reachM:800,quality:ShadowGenerator.QUALITY_HIGH},
];
/** Share of the light that a shadow lets through. The sun leaves none; the moon is so weak that a tree's shadow would be a black hole in the road. */
export const shadeOpen=(daylight:number):number=>.55*(1-Math.min(1,Math.max(0,daylight)));
export function createSunShadows(light:DirectionalLight,look:number,texels:number):CascadedShadowGenerator|null{
 const level=SHADOW_LEVELS[Math.max(0,Math.min(SHADOW_LEVELS.length-1,Math.round(look)))];if(!level||texels<=0)return null;
 const g=new CascadedShadowGenerator(Math.min(level.texels,Math.max(1024,texels)),light);
 g.numCascades=level.slices;g.lambda=.86;g.shadowMaxZ=level.reachM;g.stabilizeCascades=true;g.cascadeBlendPercentage=pack.shadows!=='now'?.18:look>=3?.08:0;g.depthClamp=true;
 g.usePercentageCloserFiltering=true;g.filteringQuality=level.quality;g.bias=.0016;g.normalBias=.018;g.darkness=0;g.frustumEdgeFalloff=1;
 if(pack.shadows==='d'&&look>=3){
  g.useContactHardeningShadow=true;
  g.contactHardeningLightSizeUVRatio=penumbra(light.direction.y);
 }
 g.freezeShadowCastersBoundingInfo=true;
 drawSliceBySlice(g);
 return g;
}
/** Metres kept around a slice: what moves may have gone a little further since its place was last worked out. */
const SLICE_MARGIN_M=5;
/** Draws in each slice only what can throw a shadow into it: the engine would draw the whole list in every one of them. */
export function drawSliceBySlice(g:CascadedShadowGenerator):void{
 const map=g.getShadowMap();if(!map)return;
 const cached=new WeakMap<AbstractMesh,number[]>();
 leaveOut(map,(mesh,slice)=>{
  const stagger=pack.shadows==='c'&&slice>=2;
  const frame=stagger?mesh.getScene().getFrameId():0;
  let history=stagger?cached.get(mesh):undefined;
  if(stagger&&history&&history[slice]!==undefined&&frame%2!==slice%2)return history[slice]>0;
  const low=g.getCascadeMinExtents(slice),high=g.getCascadeMaxExtents(slice),view=g.getCascadeViewMatrix(slice);
  const keep=!low||!high||!view||reachesSlice(mesh.getBoundingInfo().boundingSphere,view.m,low,high);
  if(stagger){if(!history){history=[];cached.set(mesh,history)}history[slice]=Number(keep)}
  return keep;
 });
}
/** Whether a ball lies in the slice's square as the sun sees it. What stands on the sun's side of the slice counts too: its shadow falls in. */
export function reachesSlice(ball:{readonly centerWorld:Readonly<XYZ>;readonly radiusWorld:number},view:ArrayLike<number>,low:Readonly<XYZ>,high:Readonly<XYZ>):boolean{
 const {x,y,z}=ball.centerWorld,r=ball.radiusWorld+SLICE_MARGIN_M;
 const across=x*view[0]!+y*view[4]!+z*view[8]!+view[12]!,up=x*view[1]!+y*view[5]!+z*view[9]!+view[13]!,along=x*view[2]!+y*view[6]!+z*view[10]!+view[14]!;
 return across+r>=low.x&&across-r<=high.x&&up+r>=low.y&&up-r<=high.y&&along-r<=high.z;
}
interface XYZ {x:number;y:number;z:number}
/** Things that stand still and cast a shadow, kept by the world. */
export class SceneryCasters {
 private readonly all=new Set<AbstractMesh>();private readonly from=new Map<AbstractMesh,number>();private detail=-1;private revision=0;private seen=-1;private at:{x:number;z:number}|null=null;private casting=new Set<AbstractMesh>();private generator:ShadowGenerator|null=null;
 /** `fromDetail`: the look level from which it casts. Each caster is drawn once a slice, so the lighter levels keep to trees. */
 add(mesh:AbstractMesh,fromDetail=0):void{this.all.add(mesh);this.from.set(mesh,fromDetail);this.revision++;}
 remove(mesh:AbstractMesh):void{this.from.delete(mesh);if(this.all.delete(mesh))this.revision++;if(this.casting.delete(mesh))this.generator?.removeShadowCaster(mesh,false);}
 /** Call when the shadow maps were made anew. */
 use(generator:ShadowGenerator|null):void{this.generator=generator;this.casting=new Set();this.seen=-1;}
 get count():number{return this.casting.size;}
 /** Keeps the casters within reach of the camera in the list; checked again every few metres of travel. */
 update(camera:Vector3,reachM:number,detail:number):void{
  const g=this.generator;if(!g)return;if(detail!==this.detail){this.detail=detail;this.seen=-1;}
  if(this.seen===this.revision&&this.at&&Math.hypot(camera.x-this.at.x,camera.z-this.at.z)<12)return;
  this.seen=this.revision;this.at={x:camera.x,z:camera.z};
  for(const mesh of this.all){
   // Trees are one mesh a kind, spread out over the land: always in.
   const sphere=mesh.getBoundingInfo().boundingSphere,near=detail>=(this.from.get(mesh)??0)&&mesh.isEnabled()&&(mesh.hasThinInstances||Math.hypot(sphere.centerWorld.x-camera.x,sphere.centerWorld.z-camera.z)-sphere.radiusWorld<reachM+60);
   if(near&&!this.casting.has(mesh)){g.addShadowCaster(mesh,false);this.casting.add(mesh);}
   else if(!near&&this.casting.has(mesh)){g.removeShadowCaster(mesh,false);this.casting.delete(mesh);}
  }
 }
}

export function penumbra(vertical:number){
 const low=1-Math.min(1,Math.abs(vertical))
 return .009+.029*low*low
}
