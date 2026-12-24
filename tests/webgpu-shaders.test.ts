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
  for(const form of ['near','far','verge'] as const){const m=new StandardMaterial(`tree-${form}`,scene);new ForestPlugin(m,form,Object.fromEntries(FOREST_UNIFORMS.map(u=>[u,0])) as never);bad.push(...unevenSamples(wgsl(m)).map(b=>`${form}: ${b}`));}
  for(const kind of ['object','conifer','broadleaf'] as SnowKind[]){const m=new StandardMaterial(`snow-${kind}`,scene);new SnowCover().on(kind,m);bad.push(...unevenSamples(wgsl(m)).map(b=>`${kind}: ${b}`));}
  expect(bad).toEqual([]);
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
 });
});
