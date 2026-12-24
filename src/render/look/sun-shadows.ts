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

/** Slices, texels a slice, how far shadows reach and how far off scenery still casts, metres, by look level. */
export const SHADOW_LEVELS:readonly ({readonly slices:number;readonly texels:number;readonly reachM:number;readonly quality:number}|null)[]=[
 null,
 {slices:2,texels:1024,reachM:70,quality:ShadowGenerator.QUALITY_LOW},
 {slices:2,texels:2048,reachM:140,quality:ShadowGenerator.QUALITY_LOW},
 {slices:3,texels:2048,reachM:260,quality:ShadowGenerator.QUALITY_MEDIUM},
 {slices:4,texels:2048,reachM:480,quality:ShadowGenerator.QUALITY_MEDIUM},
 {slices:4,texels:3072,reachM:800,quality:ShadowGenerator.QUALITY_HIGH},
];
export function createSunShadows(light:DirectionalLight,look:number,texels:number):CascadedShadowGenerator|null{
 const level=SHADOW_LEVELS[Math.max(0,Math.min(SHADOW_LEVELS.length-1,Math.round(look)))];if(!level||texels<=0)return null;
 const g=new CascadedShadowGenerator(Math.min(level.texels,Math.max(1024,texels)),light);
 g.numCascades=level.slices;g.lambda=.86;g.shadowMaxZ=level.reachM;g.stabilizeCascades=true;g.cascadeBlendPercentage=look>=3?.08:0;g.depthClamp=true;
 g.usePercentageCloserFiltering=true;g.filteringQuality=level.quality;g.bias=.0016;g.normalBias=.018;g.darkness=0;g.frustumEdgeFalloff=1;
 g.freezeShadowCastersBoundingInfo=true;
 return g;
}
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
