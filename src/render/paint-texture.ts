import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { PAINT_FEATHER, RUMBLE_CUT_M, RUMBLE_PERIOD_M } from './road-markings';

const ACROSS = 32, ALONG = 256;
/** Metres of line one texture covers. */
export const PAINT_REPEAT_M = 16;

/**
 * Coverage of a painted line, as the alpha of a small texture: opaque in the middle, clear at the
 * sides of the feathered ribbon, with light wear (worn patches and small chips) along it. The
 * mipmaps average it, so a line narrower than a pixel gets fainter with distance instead of
 * flickering between drawn and missing.
 */
export function paintCoverage(): Uint8Array {
  const data = new Uint8Array(ACROSS * ALONG * 4);
  let seed = 90127;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  // Slow variation along the line, periodic over the texture.
  const waves = [3, 7, 13, 29].map(f => [f, random() * Math.PI * 2] as const);
  for (let y = 0; y < ALONG; y++) {
    const a = 2 * Math.PI * y / ALONG, worn = waves.reduce((sum, [f, phase]) => sum + Math.sin(a * f + phase), 0) / waves.length;
    for (let x = 0; x < ACROSS; x++) {
      const u = Math.abs((x + .5) / ACROSS - .5) * PAINT_FEATHER * 2, edge = Math.max(0, Math.min(1, (1 - u) * ACROSS / PAINT_FEATHER / 3 + .5));
      const chip = random() < .035 + .05 * Math.max(0, worn) ? .45 : 1;
      const i = (y * ACROSS + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * edge * chip * (.93 - .1 * Math.max(0, worn)));
    }
  }
  return data;
}

export function paintTexture(scene: Scene): RawTexture {
  const texture = RawTexture.CreateRGBATexture(paintCoverage(), ACROSS, ALONG, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  texture.name = 'road-paint-coverage';
  texture.hasAlpha = true;
  texture.wrapU = Texture.CLAMP_ADDRESSMODE; texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  texture.vScale = 1 / PAINT_REPEAT_M;
  return texture;
}

/** Small periodic visual groove texture: the clear part is the untouched road.
 * Mipmaps average the pattern over distance rather than generating thousands
 * of separate groove meshes. */
export function rumbleCoverage():Uint8Array{
  const n=64,data=new Uint8Array(n*n*4),half=RUMBLE_CUT_M/RUMBLE_PERIOD_M/2;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const v=Math.abs((y+.5)/n-.5),u=Math.abs((x+.5)/n-.5),i=(y*n+x)*4;
    const along=Math.max(0,Math.min(1,(half-v)*n)),across=Math.min(1,Math.max(0,(.5-u)*n/3));
    data[i]=data[i+1]=data[i+2]=255;data[i+3]=Math.round(190*along*across);
  }
  return data;
}
export function rumbleTexture(scene:Scene):RawTexture{
  const texture=RawTexture.CreateRGBATexture(rumbleCoverage(),64,64,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE);
  texture.name='centreline-rumble-coverage';texture.hasAlpha=true;texture.wrapU=Texture.CLAMP_ADDRESSMODE;texture.wrapV=Texture.WRAP_ADDRESSMODE;texture.anisotropicFilteringLevel=8;
  return texture;
}
