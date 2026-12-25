import type {Scene} from '@babylonjs/core/scene';
import {MATERIAL_ASSETS} from './material-assets';
import {scannedSurface,type ScannedSurface} from './surface-materials';
import type {ScenerySpec} from '../world/scenery-spec';

/** Streamed terrain UVs are world metres / 600 (one UV unit = 600 m), as for the coastal ground. */
const TERRAIN_UV_M=600;

/**
 * Forest floor, open forest and mountain meadow lie beside each other along the triangles of the ground, and one was
 * twice as bright as the next: a hard toothed edge. Each keeps a third of its difference from this middle tint, near the
 * greens the land map paints. Rock, scree, dry grass and snow keep their own.
 */
const GREEN_MIDDLE=[.62,.7,.5] as const,GREEN_KEEPS=.35,GREEN=/forest$|meadow$/;
/** The tint a ground is drawn with. */
export const groundTint=(key:string,tint:readonly number[]):[number,number,number]=>[0,1,2].map(i=>GREEN.test(key)?GREEN_MIDDLE[i]!+(tint[i]!-GREEN_MIDDLE[i]!)*GREEN_KEEPS:tint[i]!) as [number,number,number];

/**
 * The ground materials of a canyon scenery file (rock, talus, forest floor, dry grass,
 * sagebrush): the game's own scanned CC0 textures, repeated at the material's scale and tinted
 * with its linear albedo factors. Costs no new downloads.
 */
export function canyonGroundSurfaces(scene:Scene,spec:ScenerySpec,rich=true):Record<string,ScannedSurface>{
 const out:Record<string,ScannedSurface>={};
 for(const [key,m] of Object.entries(spec.materials)){
  const surface=scannedSurface(scene,`canyon-ground-${key}`,m.texture,TERRAIN_UV_M*MATERIAL_ASSETS[m.texture].widthMetres/m.repeatM,rich);
  // The minimum-quality material shares this colour object, so both get the tint.
  surface.material.albedoColor.set(...groundTint(key,m.tint));
  out[key]=surface;
 }
 return out;
}
