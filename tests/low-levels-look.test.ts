import {afterEach,describe,expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import type {Material} from '@babylonjs/core/Materials/material';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {SceneLight} from '../src/render/look/scene-light';
import {sunReach,unseenReach} from '../src/render/look/valley-shade';
import {lightPlainly} from '../src/render/plain-light';
import {SnowCover} from '../src/render/snow-cover';
import {VERGE_VERTEX} from '../src/render/look/forest-shaders';

const scenes:Scene[]=[];const engines:NullEngine[]=[];
const newScene=()=>{const engine=new NullEngine(),scene=new Scene(engine);engines.push(engine);scenes.push(scene);return scene;};
afterEach(()=>{for(const s of scenes.splice(0))s.dispose();for(const e of engines.splice(0))e.dispose();});
const code=(material:Material,plugin:string,language=0)=>Object.values((material.pluginManager!.getPlugin(plugin) as unknown as {getCustomCode:(type:string,language:number)=>Record<string,string>}).getCustomCode('fragment',language)).join('\n');

describe('the plain materials of the lower levels in the shared light',()=>{
 it('are lit once: the plain light steps aside where the shared one is in the scene',()=>{
  const without=new StandardMaterial('rail-minimum-lit-diffuse',newScene());lightPlainly(without);expect(without.pluginManager!.getPlugin('PlainLight')).toBeTruthy();
  const scene=newScene();SceneLight.of(scene);const lit=new StandardMaterial('rail-minimum-lit-diffuse',scene);lightPlainly(lit);
  expect(lit.pluginManager!.getPlugin('SceneLight')).toBeTruthy();expect(lit.pluginManager!.getPlugin('PlainLight')).toBeNull();
 });
 it('take the colour they share with the full materials as linear, or concrete turns nearly black',()=>{
  const scene=newScene();SceneLight.of(scene);
  for(const language of [0,1]){
   expect(code(new StandardMaterial('rail-minimum-lit-diffuse',scene),'SceneLight',language)).toMatch(/slToLinear\(baseColor\.(xyz|rgb)\)\*diffuseColor/);
   expect(code(new StandardMaterial('carriageway-white-lines',scene),'SceneLight',language)).not.toMatch(/slToLinear\(baseColor\.(xyz|rgb)\)\*diffuseColor/);
  }
 });
 it('mirror the sky on water and on a wet road only',()=>{
  const scene=newScene();SceneLight.of(scene);const mirrors=(name:string)=>code(new StandardMaterial(name,scene),'SceneLight').includes('slBent');
  expect(['river-water-silty-minimum-lit-diffuse','coastal-water-minimum','asphalt-minimum-lit-diffuse'].map(mirrors)).toEqual([true,true,true]);
  expect(['coastal-earth-minimum-lit-diffuse','building-facades-minimum-lit-diffuse'].map(mirrors)).toEqual([false,false]);
 });
 it('leave a road sign its own colours at night instead of washing it out',()=>{
  const scene=newScene();SceneLight.of(scene);expect(code(new StandardMaterial('road-sign-faces-0',scene),'SceneLight')).not.toContain('slToLinear(emissiveColor)');
  expect(code(new StandardMaterial('lamp',scene),'SceneLight')).toContain('slToLinear(emissiveColor)');
 });
 it('lose a low sun where no hill can be looked for, and keep a high one',()=>{
  const at=(y:number)=>unseenReach({x:Math.sqrt(1-y*y),y,z:0})[3];
  expect(at(.02)).toBe(0);expect(at(.08)).toBeGreaterThan(.3);expect(at(.08)).toBeLessThan(.7);expect(at(.5)).toBe(1);
  expect(sunReach({x:.9,y:.08,z:0},null,{x:0,y:1,z:0})).toEqual([0,0,0,1]);
 });
});

describe('snow by height',()=>{
 it('lies on crowns as on the ground, in both shading languages',()=>{
  const scene=newScene(),snow=new SnowCover();
  for(const kind of ['conifer','broadleaf'] as const){const m=new StandardMaterial(kind,scene);snow.on(kind,m);
   for(const language of [0,1]){const c=code(m,`SnowCover-${kind}`,language);expect(c).toMatch(/snowDeep=max\([^;]*snowState\.x[^;]*snowPlane/);expect(c).toContain('*snowDeep');}}
 });
 it('buries the grass where it is deep',()=>{
  const share=/step\(outTrTone\.w\*([\d.]+),trOwn\)/.exec(VERGE_VERTEX);expect(Number(share?.[1])).toBeGreaterThan(1);
 });
});
