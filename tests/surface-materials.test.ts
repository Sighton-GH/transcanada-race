import {afterEach,describe,expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {MATERIAL_ASSETS} from '../src/render/material-assets';
import {groundUvMetres,scannedSurface} from '../src/render/surface-materials';

const engines:NullEngine[]=[];
afterEach(()=>{for(const engine of engines.splice(0))engine.dispose();});
describe('source-preserving surface materials',()=>{
 it('distributes exactly the registered bytes under immutable local paths',()=>{
  const register=JSON.parse(readFileSync('assets/art-source/material-register.json','utf8'));
  expect(register.license).toBe('CC0-1.0');expect(register.runtimeExternalRequests).toBe(false);
  expect(register.assets).toHaveLength(3);let maps=0;
  for(const asset of register.assets){
   const runtime=MATERIAL_ASSETS[asset.id as keyof typeof MATERIAL_ASSETS];expect(runtime.widthMetres).toBe(asset.widthMetres);
   for(const kind of ['diffuse','normal','arm'] as const){
    const source=asset.maps[kind],body=readFileSync('public'+runtime[kind]);
    expect(body.length).toBe(source.bytes);expect(createHash('sha256').update(body).digest('hex')).toBe(source.sha256);
    expect(createHash('md5').update(body).digest('hex')).toBe(source.sourceMd5);
    expect(runtime[kind]).toMatch(new RegExp(`^/art/materials/${asset.id}-${kind}-${source.sha256.slice(0,16)}\\.jpg$`));maps++;
   }
  }
  expect(maps).toBe(9);
 });
 it('keeps physical texture width and data-map colour spaces through quality changes',()=>{
  const engine=new NullEngine(),scene=new Scene(engine);engines.push(engine);
  const surface=scannedSurface(scene,'road-material-fixture','clean_asphalt',3),[diffuse,normal,arm]=surface.textures;
  expect(surface.textures).toHaveLength(3);expect(diffuse!.gammaSpace).toBe(true);expect(normal!.gammaSpace).toBe(false);expect(arm!.gammaSpace).toBe(false);
  for(const texture of surface.textures){expect(texture.uScale).toBeCloseTo(3/2.1);expect(texture.vScale).toBe(texture.uScale);expect(texture.wrapU).toBe(Texture.WRAP_ADDRESSMODE);}
  expect(surface.material.useRoughnessFromMetallicTextureAlpha).toBe(false);expect(surface.material.useRoughnessFromMetallicTextureGreen).toBe(true);expect(surface.material.useAmbientOcclusionFromMetallicTextureRed).toBe(true);
  surface.setDetail(false,2);expect(surface.material.bumpTexture).toBeNull();expect(diffuse!.anisotropicFilteringLevel).toBe(2);
  surface.setDetail(true,8);expect(surface.material.bumpTexture).toBe(normal);expect(diffuse!.uScale).toBeCloseTo(3/2.1);
  surface.dispose();for(const texture of surface.textures)expect(scene.textures).not.toContain(texture);expect(scene.materials).not.toContain(surface.material);
  // Babylon's scene-owned shared BRDF lookup remains valid for other PBR surfaces.
  scene.dispose();
 });
 it('projects variable-width shoulder UVs without changing geometry or physical scale',()=>{
  const points=[-6,3,10,6,4,10,-9,8,18,9,9,18],before=[...points];
  expect(groundUvMetres(points)).toEqual([-6,10,6,10,-9,18,9,18]);expect(points).toEqual(before);
 });
});
