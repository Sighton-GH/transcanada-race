import type {Scene} from '@babylonjs/core/scene';
import {MATERIAL_ASSETS} from './material-assets';
import {scannedSurface,type ScannedSurface} from './surface-materials';
import type {ScenerySpec} from '../world/scenery-spec';

/** Streamed terrain UVs are world metres / 600 (one UV unit = 600 m), as for the coastal ground. */
const TERRAIN_UV_M=600;

/**
 * The ground materials of a canyon scenery file (rock, talus, forest floor, dry grass,
 * sagebrush): the game's own scanned CC0 textures, repeated at the material's scale and tinted
 * with its linear albedo factors. Costs no new downloads. `wanted` picks some of them.
 */
export function canyonGroundSurfaces(scene:Scene,spec:Pick<ScenerySpec,'materials'>,wanted:(key:string)=>boolean=()=>true):Record<string,ScannedSurface>{
 const out:Record<string,ScannedSurface>={};
 for(const [key,m] of Object.entries(spec.materials)){
  if(!wanted(key))continue;
  const surface=scannedSurface(scene,`canyon-ground-${key}`,m.texture,TERRAIN_UV_M*MATERIAL_ASSETS[m.texture].widthMetres/m.repeatM);
  // The minimum-quality material shares this colour object, so both get the tint.
  surface.material.albedoColor.set(m.tint[0],m.tint[1],m.tint[2]);
  out[key]=surface;
 }
 return out;
}
