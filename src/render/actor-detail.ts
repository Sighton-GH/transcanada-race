import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {DistantCar} from './distant-car';

/**
 * How much of a rival or traffic car is drawn at a distance. A car rig is about 27 separately
 * drawn meshes and a race grid holds 16 of them, so parts too small to see are left out. Purely
 * visual: collision bodies are unaffected.
 */
/** Brake discs, calipers and other small hardware are drawn within this distance of the camera. */
export const SMALL_PARTS_M=35;
/** Wheel rims, mirrors and trim are drawn within this distance; beyond it the body, glass, lamps and tyres remain. */
export const TRIM_PARTS_M=110;
/** Beyond this distance a car is one merged mesh and its lamps (distant-car.ts). */
export const WHOLE_CAR_M=150;
/** Whole cars cast shadows within this distance of the player; the shadow map then stays fine enough to be sharp. */
export const SHADOW_NEAR_M=45;
/** Bodies alone cast shadows within this distance. */
export const SHADOW_FAR_M=130;
/** Extra distance before a part is dropped again, so a car driving alongside never flickers. */
const HYSTERESIS=1.12;

export type PartSize='large'|'trim'|'small';
/** Size class of a rig part from its own (unscaled by distance) bounding box. */
export function partSize(mesh:Mesh):PartSize{
 const e=mesh.getBoundingInfo().boundingBox.extendSize,s=mesh.scaling,r=Math.hypot(e.x*s.x,e.y*s.y,e.z*s.z);
 return r>=.45?'large':r>=.36?'trim':'small';
}
/** Parts that cast a shadow worth drawing: the body and tyres, not the disc behind a wheel. */
export function shadowParts(meshes:readonly Mesh[]):Mesh[]{return meshes.filter(mesh=>partSize(mesh)==='large'&&!/glaz|window/.test(mesh.name));}

export type DetailLevel=0|1|2;
/** 0 body only, 1 with trim, 2 everything; `previous` holds a level a little longer on the way out. */
export function detailLevel(distanceM:number,previous:DetailLevel,small=SMALL_PARTS_M,trim=TRIM_PARTS_M):DetailLevel{
 if(distanceM<=small*(previous===2?HYSTERESIS:1))return 2;
 return distanceM<=trim*(previous>=1?HYSTERESIS:1)?1:0;
}

interface Shadows {addShadowCaster(mesh:Mesh,includeDescendants?:boolean):unknown;removeShadowCaster(mesh:Mesh,includeDescendants?:boolean):unknown}
/** Draw detail and shadow casting of one car other than the player's. */
export class ActorDetail {
 private readonly trim:Mesh[]=[];private readonly small:Mesh[]=[];private readonly casters:Mesh[];private readonly body:Mesh[];
 private level:DetailLevel=2;private shadowLevel:DetailLevel=0;private casting:readonly Mesh[]=[];
 constructor(meshes:readonly Mesh[],private readonly far:DistantCar|null=null,private readonly skin:{readonly mesh:Mesh;detail(level:DetailLevel):void}|null=null,/** Below 1, parts are left out nearer by: Medium. */public reach=1){
  // A car in one mesh leaves its own small parts out, and casts its whole shadow in one draw.
  if(skin){this.casters=this.body=[skin.mesh];return;}
  for(const mesh of meshes){const size=partSize(mesh);if(size==='trim')this.trim.push(mesh);else if(size==='small')this.small.push(mesh);}
  this.casters=shadowParts(meshes);
  const span=(m:Mesh)=>m.getBoundingInfo().boundingBox.extendSize.length();
  this.body=this.casters.length?[this.casters.reduce((a,b)=>span(b)>span(a)?b:a)]:[];
 }
 /** Distances in metres from the camera (what can be seen) and from the player (where shadows matter). */
 update(cameraM:number,playerM:number,shadow:Shadows|null){
  const level=detailLevel(cameraM,this.level,SMALL_PARTS_M*this.reach,TRIM_PARTS_M*this.reach);
  if(level!==this.level){this.level=level;this.skin?.detail(level);for(const mesh of this.trim)mesh.isVisible=level>=1;for(const mesh of this.small)mesh.isVisible=level>=2;}
  if(this.far){
   const distance=Math.min(cameraM,playerM);
   if(this.far.shown){if(distance<WHOLE_CAR_M)this.far.hide();else this.far.refresh();}else if(distance>WHOLE_CAR_M*HYSTERESIS)this.far.show();
  }
  if(!shadow){this.casting=[];this.shadowLevel=0;return;}
  this.shadowLevel=detailLevel(playerM,this.shadowLevel,SHADOW_NEAR_M,SHADOW_FAR_M);
  const wanted=this.shadowLevel===2?this.casters:this.shadowLevel===1?this.body:[];
  if(wanted===this.casting||wanted.length===0&&this.casting.length===0)return;
  this.stopCasting(shadow);for(const mesh of wanted)shadow.addShadowCaster(mesh,false);this.casting=wanted;
 }
 /** The shadow generator was replaced: nothing is registered with the new one yet. */
 resetShadows(){this.casting=[];this.shadowLevel=0;}
 stopCasting(shadow:Shadows|null){if(shadow)for(const mesh of this.casting)shadow.removeShadowCaster(mesh,false);this.casting=[];}
}
