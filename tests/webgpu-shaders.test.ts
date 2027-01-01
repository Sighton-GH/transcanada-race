import {afterEach,describe,expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import type {Material} from '@babylonjs/core/Materials/material';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {SceneLight} from '../src/render/look/scene-light';
import {LITE_LOOKS,lookLike,type SurfaceKind} from '../src/render/look/surface-look';
import {FOREST_UNIFORMS,ForestPlugin} from '../src/render/look/forest-shaders';
import {SkyDome} from '../src/render/look/sky-dome';
import {SnowCover,type SnowKind} from '../src/render/snow-cover';
import {createLandMaterial,createLandNoise,LandState} from '../src/render/land-shader';
import {LandGround} from '../src/render/land-ground';
import {writesToFixed} from './support/fixed-values';
import {unevenSamples} from './support/uneven-samples';

let engine:NullEngine|null=null,scene:Scene|null=null;
afterEach(()=>{scene?.dispose();engine?.dispose();scene=engine=null;});
/** All that the plugins put into a material's WebGPU pixel shader. */
const wgsl=(material:Material)=>{
 const plugins=(material.pluginManager as unknown as {_plugins:{getCustomCode:(type:string,language:number)=>Record<string,string>|null}[]})._plugins;
 return plugins.flatMap(p=>Object.values(p.getCustomCode('fragment',1)??{})).join('\n');
};

describe('pixel shaders in WebGPU',()=>{
 it('tells an even branch from an uneven one',()=>{
  expect(unevenSamples('if(uniforms.lookLevel.x>1.5){let a=textureSample(n,s,p);}')).toEqual([]);
  expect(unevenSamples('if(bore.w<2.5){let a=textureSampleLevel(n,s,p,0.);}')).toEqual([]);
  expect(unevenSamples('if(bore.w<2.5){let a=textureSample(n,s,p);}')).toHaveLength(1);
  expect(unevenSamples('if(uniforms.k.x>1.){if(bore.w<2.5){a=1.;}else{a=fwidth(b);}}')).toHaveLength(1);
  expect(unevenSamples('fn read(p: vec2f)->f32 {return textureSample(n,s,p).x;}\nif(bore.w<2.5){a=read(p);}')).toHaveLength(1);
 });
 it('read no picture with its own sharpness where only some pixels of a triangle do',()=>{
  engine=new NullEngine();scene=new Scene(engine);SceneLight.of(scene);const bad:string[]=[];
  for(const kind of Object.keys(LITE_LOOKS) as SurfaceKind[])for(const material of [new PBRMaterial(`full-${kind}`,scene),new StandardMaterial(`plain-${kind}-minimum`,scene)]){
   lookLike(scene,kind,material);if(kind==='road'||kind==='land')new SnowCover().on(kind==='road'?'road':'ground',material);bad.push(...unevenSamples(wgsl(material)).map(b=>`${material.name}: ${b}`));}
  for(const form of ['near','far','verge','blade'] as const){const m=new StandardMaterial(`tree-${form}`,scene);new ForestPlugin(m,form,Object.fromEntries(FOREST_UNIFORMS.map(u=>[u,0])) as never);bad.push(...unevenSamples(wgsl(m)).map(b=>`${form}: ${b}`));}
  for(const kind of ['object','conifer','broadleaf'] as SnowKind[]){const m=new StandardMaterial(`snow-${kind}`,scene);new SnowCover().on(kind,m);bad.push(...unevenSamples(wgsl(m)).map(b=>`${kind}: ${b}`));}
  expect(bad).toEqual([]);
 });
 it('give no new value to a name that WebGPU has fixed',()=>{
  expect(writesToFixed('let a: f32=1.;var b: f32=a;b=2.;b+=a;if(a==b){let c=a;}')).toEqual([]);
  expect(writesToFixed('let a: vec3f=x;\na=mix(a,b,.5);')).toEqual(['a']);expect(writesToFixed('{let a=1.;}{var a=2.;a+=1.;}')).toEqual([]);
  engine=new NullEngine();scene=new Scene(engine);SceneLight.of(scene);
  const dome=new SkyDome(scene),materials:Material[]=[createLandMaterial(scene,'land',new LandState(),createLandNoise(scene)),dome.material,dome.cloudMaterial,dome.skyOverMaterial],ground=[new PBRMaterial('ground',scene),new StandardMaterial('ground-minimum',scene)],hill=new StandardMaterial('hill',scene);
  const land=new LandGround(scene,'full');land.on(...ground);land.onHill(hill);materials.push(...ground,hill);
  for(const kind of Object.keys(LITE_LOOKS) as SurfaceKind[])for(const material of [new PBRMaterial(`full-${kind}`,scene),new StandardMaterial(`plain-${kind}-minimum`,scene)]){lookLike(scene,kind,material);new SnowCover().on(kind==='road'?'road':'ground',material);materials.push(material);}
  for(const form of ['near','far','verge','blade'] as const){const m=new StandardMaterial(`tree-${form}`,scene);new ForestPlugin(m,form,Object.fromEntries(FOREST_UNIFORMS.map(u=>[u,0])) as never);materials.push(m);}
  expect(materials.flatMap(m=>writesToFixed(wgsl(m)).map(name=>`${m.name}: ${name}`))).toEqual([]);
 });
 it('leave room for the ground map among the 16 values that go from corners to pixels',()=>{
  const forced=(webgpu:boolean)=>{const e=engine=new NullEngine();if(webgpu)Object.defineProperty(e,'isWebGPU',{value:true});scene=new Scene(e);const m=new PBRMaterial('ground',scene);new LandGround(scene,'full').on(m);const was=m.forceIrradianceInFragment;scene.dispose();e.dispose();scene=engine=null;return was;};
  // Four sun shadows take 9, place, direction and three pictures 5, the place on the map 1 and the front of the surface 1: none is left for the sky's light.
  expect(forced(true)).toBe(true);expect(forced(false)).toBe(false);
 });
 it('gives every part of the land one shade, whichever scan it carries, and keeps lamps off the glass of a driving mirror',()=>{
  engine=new NullEngine();scene=new Scene(engine);SceneLight.of(scene);
  const land=new PBRMaterial('canyon-ground-rock',scene),road=new PBRMaterial('asphalt',scene);lookLike(scene,'land',land);lookLike(scene,'road',road);
  expect(wgsl(land)).toContain('outParams.ambientOcclusionColor=');expect(wgsl(road)).not.toContain('outParams.ambientOcclusionColor=');
  const code=wgsl(new PBRMaterial('mirror-silver',scene)),from=code.indexOf('#ifndef REFLECTIONMAP_PROJECTION'),to=code.indexOf('#endif',from),lamps=code.indexOf('lampTotal',from);
  expect(from).toBeGreaterThan(-1);expect(lamps).toBeGreaterThan(from);expect(lamps).toBeLessThan(to);
 });
 it('draws the clouds from the sky alone, so that nothing in them stays put on the screen while the view turns',()=>{
  engine=new NullEngine();scene=new Scene(engine);const sky=new SkyDome(scene),code=wgsl(sky.material),uses=[...code.matchAll(/fragmentInputs\.position\.xy/g)].map(m=>m.index!);
  // The one use left is the last line's grain of a third of a percent, against bands in the dark.
  expect(uses).toHaveLength(1);expect(code.slice(uses[0]!-60,uses[0]!+60)).toContain('.003');
  // In a picture of their own: no grain in it, and the sky over them finds its place in it by the pixel.
  const clouds=wgsl(sky.cloudMaterial),over=wgsl(sky.skyOverMaterial);
  expect(clouds).not.toContain('fragmentInputs.position.xy');expect(over.match(/fragmentInputs\.position\.xy/g)).toHaveLength(2);
  expect(over).toContain('textureSampleLevel(skyClouds,skyCloudsSampler,');expect(code+clouds).not.toContain('skyClouds');
 });
 it('gives the sky, its clouds and the sky over them a shader each',()=>{
  // Babylon gives materials whose plugins have the same names one shader between them: the clouds' picture held a whole sky.
  engine=new NullEngine();scene=new Scene(engine);const sky=new SkyDome(scene),plugins=[sky.material,sky.cloudMaterial,sky.skyOverMaterial].map(m=>m.pluginManager!.getPlugin('SkyDome')!);
  expect(new Set(plugins.map(p=>p.getClassName())).size).toBe(3);
  for(const language of [0,1])expect(new Set(plugins.map(p=>JSON.stringify(p.getCustomCode('fragment',language)))).size).toBe(3);
 });
});
