import {afterEach,describe,expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {missingPicture,scannedSurface} from '../src/render/surface-materials';

const engines:NullEngine[]=[];
afterEach(()=>{for(const engine of engines.splice(0))engine.dispose();});

function asphalt(){
 const engine=new NullEngine();engines.push(engine);
 const scene=new Scene(engine);
 return scannedSurface(scene,'clean-asphalt','clean_asphalt',4,true);
}

describe('a surface picture that never arrives',()=>{
 it('draws the surface plain instead of not at all',()=>{
  const surface=asphalt(),said:string[]=[];
  expect(surface.material.albedoTexture).not.toBeNull();
  missingPicture(surface,'diffuse','/art/materials/clean_asphalt-diffuse-gone.jpg',message=>said.push(message));
  // The material no longer holds a picture that will never be ready, so the surface is drawn.
  expect(surface.material.albedoTexture).toBeNull();
  expect(surface.minimumMaterial.diffuseTexture).toBeNull();
  // Plain mid grey, not white: the road still reads as road.
  expect(surface.material.albedoColor.r).toBeCloseTo(.45);
  expect(surface.minimumMaterial.diffuseColor.r).toBeCloseTo(.45);
  expect(said).toHaveLength(1);
  expect(said[0]).toContain('clean_asphalt-diffuse-gone.jpg');
 });

 it('lets go of only the picture that failed',()=>{
  const surface=asphalt();
  const arm=surface.material.metallicTexture;
  missingPicture(surface,'normal','/art/materials/clean_asphalt-normal-gone.jpg',()=>undefined);
  expect(surface.material.bumpTexture).toBeNull();
  expect(surface.material.albedoTexture).not.toBeNull();
  expect(surface.material.metallicTexture).toBe(arm);
 });
});
