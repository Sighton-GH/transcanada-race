import { afterAll, describe, expect, it, vi } from 'vitest';
import { FACE, ThingBuilder } from '../src/world/land-things';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { postBends, roadsidePosts } from '../src/world/roadside-damage';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { Material } from '@babylonjs/core/Materials/material';
import type { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { LocalFrame } from '../src/world/geodesy';
import { localVerticalAt } from '../src/world/race-vertical';
import { RACE_FRAME_ORIGIN } from '../src/race/legs';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { skyShare } from '../src/render/land-cards';
import { LandAnimals } from '../src/render/land-animals';
import { LandGround } from '../src/render/land-ground';
import { groundTint } from '../src/render/canyon-ground';
import { scannedSurface } from '../src/render/surface-materials';
import { lookLike } from '../src/render/look/surface-look';
import { ROUTE_SCENERY } from '../src/world/canyon-scenery';
import { LandThingsMaterial } from '../src/render/land-things';
import { ANIMALS, FLIGHT_POINTS } from '../src/world/wildlife';

/** Words that a WGSL shader may not use as a name (https://www.w3.org/TR/WGSL/#reserved-words), and its keywords. One slip and nothing with that material is drawn under WebGPU. */
const RESERVED = new Set(`NULL Self abstract active alignas alignof as asm asm_fragment async attribute auto await become cast catch class co_await co_return co_yield coherent column_major common compile
compile_fragment concept const_cast consteval constexpr constinit crate debugger decltype delete demote demote_to_helper do dynamic_cast enum explicit export extends extern external fallthrough filter final
finally friend from fxgroup get goto groupshared highp impl implements import inline instanceof interface layout lowp macro macro_rules match mediump meta mod module move mut mutable namespace new nil
noexcept noinline nointerpolation non_coherent noncoherent noperspective null nullptr of operator package packoffset partial pass patch pixelfragment precise precision premerge priv protected pub public
readonly ref regardless register reinterpret_cast require resource restrict self set shared sizeof smooth snorm static static_assert static_cast std subroutine super target template this thread_local throw
trait try type typedef typeid typename typeof union unless unorm unsafe unsized use using varying virtual volatile wgsl where with writeonly yield alias break case const const_assert continue continuing
default diagnostic discard else enable false fn for if let loop override requires return struct switch true var while`.split(/\s+/));

const engine = new NullEngine(), scene = new Scene(engine);
afterAll(() => { scene.dispose(); engine.dispose(); });
const pluginsOf = (material: Material) => (material as unknown as { pluginManager: { _plugins: MaterialPluginBase[] } }).pluginManager._plugins;

describe('the shaders of the land', () => {
  const full = new LandGround(scene, 'full'), small = new LandGround(scene, 'small'), things = new LandThingsMaterial(scene);
  const pbr = new PBRMaterial('ground', scene), plain = new StandardMaterial('plain', scene), least = new StandardMaterial('least', scene), hill = new StandardMaterial('hill', scene);
  full.on(pbr, plain); small.on(least); full.onHill(hill);
  it.each([['detailed ground', pbr], ['plain ground', plain], ['lowest ground', least], ['hillside', hill], ['buildings, poles and trains', things.material]] as const)('names nothing with a word that WebGPU keeps for itself, on the %s', (_name, material) => {
    for (const plugin of pluginsOf(material)) for (const stage of ['vertex', 'fragment']) {
      const wgsl = Object.values(plugin.getCustomCode(stage, 1) ?? {}).join('\n'), glsl = Object.values(plugin.getCustomCode(stage, 0) ?? {}).join('\n');
      for (const [, name] of wgsl.matchAll(/\b(?:let|var(?:<\w+>)?|fn)\s+(\w+)/g)) expect(RESERVED.has(name!), name).toBe(false);
      for (const [code, others] of [[wgsl, /\bundefined\b|NaN|\bvec[234]\(|\b(?:float|highp)\s/], [glsl, /\bundefined\b|NaN|vec[234]f|uniforms\.|fragmentInputs|\blet\s/]] as const) {
        expect(code).not.toMatch(others); expect(code.split('{').length, `${stage} braces`).toBe(code.split('}').length); expect(code.split('(').length, `${stage} brackets`).toBe(code.split(')').length);
      }
    }
  });
  it('paints no open water on a steep slope, in any drawing: the hill shows, and only a brook runs down it', () => {
    const slope = new StandardMaterial('slope', scene); small.onHill(slope); // the maps of the Minimum level
    for (const material of [pbr, hill, slope]) for (const language of [0, 1]) {
      const code = pluginsOf(material).find(p => p.name === 'LandGround')!.getCustomCode('fragment', language)!.CUSTOM_FRAGMENT_MAIN_BEGIN!, at = code.indexOf('#ifndef LANDRICH'), middle = code.indexOf('#else', at);
      expect(code).toMatch(/steep=1\.-smoothstep\(\.94,\.98,landUp\);/);
      for (const drawing of [code.slice(at, middle), code.slice(middle)]) { expect(drawing).toMatch(/steep\*=(smoothstep\(2\.,6\.,|landWater;)/); expect(drawing).toMatch(/landWater[^;]*=[^;]*1\.-steep/); expect(drawing).toMatch(/landCover[^;]*=[^;]*1\.-steep/); }
    }
  });
  it('classifies near mapped ground steepness using true geographic up in both shader languages',()=>{
    const frame=new LocalFrame(RACE_FRAME_ORIGIN),at=frame.toLocal({lat:51.18,lon:-115.57,height:1400}),up=localVerticalAt(frame,at).up;
    expect(Math.hypot(up.x,up.z)).toBeGreaterThan(.02);
    full.setUp(up);
    for(const material of [pbr,hill]){
      const plugin=pluginsOf(material).find(p=>p.name==='LandGround')!;
      const values=new Map<string,number[]>();plugin.bindForSubMesh({updateFloat4:(name:string,...v:number[])=>values.set(name,v),updateFloat:()=>{},setTexture:()=>{}} as unknown as UniformBuffer,scene,engine,null as never);
      expect(values.get('landNormalUp')).toEqual([up.x,up.y,up.z,0]);
      for(const language of [0,1]){
        const code=plugin.getCustomCode('fragment',language)!.CUSTOM_FRAGMENT_MAIN_BEGIN!;
        expect(code).toMatch(/landUp=dot\(normalize\(/);
        expect(code).toContain(language?'uniforms.landNormalUp.xyz':'landNormalUp.xyz');
      }
    }
  });
  it('does not paint mapped lake reflections on steep terrain at Minimum quality either',()=>{
    const plugin=pluginsOf(least).find(p=>p.name==='LandGround')!;
    for(const language of [0,1]){
      const code=plugin.getCustomCode('fragment',language)!.CUSTOM_FRAGMENT_UPDATE_DIFFUSE!;
      expect(code).toContain(language?'uniforms.landNormalUp.xyz':'landNormalUp.xyz');
      expect(code).toMatch(/steep=1\.-smoothstep\(\.94,\.98,landUp\);/);
      expect(code).toContain('steep*=smoothstep(2.,6.,landShore)');
      expect(code).toContain('landWater*=1.-steep');
      expect(code).toContain('*(1.-lkWild)*(1.-steep)');
    }
  });
  it('adds no picture read to the lowest ground, at a pixel or at a corner: its corners carry the land', () => {
    for (const language of [0, 1]) for (const stage of ['vertex', 'fragment']) {
      const code = Object.values(pluginsOf(least).find(p => p.name === 'LandGround')!.getCustomCode(stage, language)!).join('\n');
      expect(code).toContain('vLandTint'); expect(code).not.toMatch(/texture|texelFetch|sampler|landNoise/i);
    }
  });
  it('has a name for each form of the ground\'s code: compiled shaders are kept by it', () => {
    const names = [plain, least, hill].map(material => pluginsOf(material).find(p => p.name === 'LandGround')!.getClassName()); expect(new Set(names).size).toBe(3);
  });
  it('uses defined increasing smoothstep edges for sleepers and rail paint in both renderers',()=>{
    const plugin=pluginsOf(things.material).find(p=>p.name==='LandThings')!;
    for(const language of [0,1]){
      const code=plugin.getCustomCode('fragment',language)!.CUSTOM_FRAGMENT_MAIN_BEGIN!;
      expect(code).toContain('1.-smoothstep(.24,.3,abs(fract(at.y/.6)-.5))');
      expect(code).toContain('1.-smoothstep(.045,.075+blur*.6,abs(across-.7175))');
      expect(code).not.toMatch(/smoothstep\(\.3,\.24|smoothstep\(\.075\+blur\*\.6,\.045/);
    }
  });
  it('leaves none of the sky\'s light on far trees and buildings after dark', () => {
    expect(skyShare(-.05)).toBe(0); expect(skyShare(.6)).toBe(1); expect(skyShare(.04)).toBeLessThan(.2);
    for (let y = -.1; y < .5; y += .02) expect(skyShare(y + .02)).toBeGreaterThanOrEqual(skyShare(y));
  });
});

describe('the animals', () => {
  it('are drawn near the car wherever the others of their tile stand', () => {
    const things = new LandThingsMaterial(scene), root = new TransformNode('root', scene), animals = new LandAnimals(things, root); animals.setDistance(400);
    const spot = (x: number) => [ANIMALS.indexOf('deer'), .5, ...Array.from({ length: FLIGHT_POINTS }, () => [x, 0, 0]).flat()];
    animals.add(Float32Array.from([...spot(2000), ...spot(100), ...spot(130)]), { x: 0, y: 0, z: 0 });
    animals.update(1, { x: 0, z: 0 }); expect(animals.drawn).toBe(2);
    animals.update(2, { x: 1950, z: 0 }); expect(animals.drawn).toBe(1);
    animals.setDistance(0); animals.update(3, { x: 0, z: 0 }); expect(animals.drawn).toBe(0);
  });
});

describe('two kinds of ground side by side', () => {
  // The kinds of ground lie beside each other triangle by triangle: whatever one of them drew by its own scan or tint showed as a toothed line.
  it('takes nothing from the scan or the tint of its own material, at any level', () => {
    const gravel = scannedSurface(scene, 'interior-rock', 'gravel_ground_01', 600), forest = scannedSurface(scene, 'open-forest', 'forrest_ground_01', 600), land = new LandGround(scene, 'full'); gravel.material.albedoColor.set(.9, .4, .2);
    const made = [gravel, forest].map(surface => { land.on(surface.material, surface.minimumMaterial); lookLike(scene, 'land', surface.material, surface.minimumMaterial); return [surface.material, surface.minimumMaterial].map(material => pluginsOf(material).filter(p => /^(LandGround|Surface-)/.test(p.name)).map(p => [0, 1].map(language => p.getCustomCode('fragment', language)))); });
    expect(made[0]).toEqual(made[1]);
    for (const code of made[0]![1]!.flat().map(c => c!.CUSTOM_FRAGMENT_UPDATE_DIFFUSE!)) expect(code).not.toMatch(/\*diffuseColor/);
    // What lies under the painted land there is written whole before the map goes over it.
    for (const c of made[0]![0]!.flat()) { const albedo = c!.CUSTOM_FRAGMENT_UPDATE_ALBEDO!; expect(albedo).toMatch(/surfaceAlbedo=(lkAlbedo|mix\(surfaceAlbedo)/); expect(albedo).not.toContain('albedoSampler'); }
  });
  it('keeps forest floors, open forest and meadow within a third of one another in every section', () => {
    const light = (t: readonly number[]) => t[0]! * .3 + t[1]! * .59 + t[2]! * .11;
    for (const [section, { materials }] of Object.entries(ROUTE_SCENERY)) {
      const greens = Object.keys(materials).filter(k => /forest$|meadow$/.test(k)).map(k => light(groundTint(k, materials[k]!.tint)));
      expect(greens.length, section).toBeGreaterThan(0); expect(Math.max(...greens) / Math.min(...greens), section).toBeLessThan(1.34);
      for (const [key, m] of Object.entries(materials)) if (!/forest$|meadow$/.test(key)) expect(groundTint(key, m.tint)).toEqual(m.tint);
    }
  });
});

it('bends line directions with the posts and uploads one final pose per frame', () => {
  const out = new ThingBuilder();
  for (const x of [0, 1]) {
    out.begin(x, 0, true, true);
    const finish = out.post();
    out.line({x, y: -.25, z: 0}, {x, y: 2, z: 0}, .05, [100,100,100], true);
    finish();
  }
  const parts = out.finish(), part = parts[0]!, original = part.normals.slice();
  const posts = roadsidePosts({parts, lamps: new Float32Array(), rails: [], solids: out.standing, animals: new Float32Array()}, {x:0,y:0,z:0});
  const material = new LandThingsMaterial(scene), mesh = material.tilePart('poles', part);
  const upload = vi.spyOn(mesh, 'updateVerticesData');
  for (const post of posts) postBends.get(post)!({angle:Math.PI/2, dx:1, dz:0, seconds:1});
  expect(Array.from(part.normals.slice(16,19))).toEqual([127,0,0]);
  scene.onBeforeRenderObservable.notifyObservers(scene);
  expect(upload).toHaveBeenCalledTimes(1);
  for (const post of posts) postBends.get(post)!();
  scene.onBeforeRenderObservable.notifyObservers(scene);
  expect(part.normals).toEqual(original);
  expect(upload).toHaveBeenCalledTimes(2);
  mesh.dispose();
  material.dispose();
});

it('rehearses the animal layout before the first resident appears',()=>{
 const material=new LandThingsMaterial(scene),root=new TransformNode('animals',scene);
 const animals=new LandAnimals(material,root),mesh=animals.rehearse()!;
 expect(mesh.hasThinInstances).toBe(true);expect(mesh.material).toBe(material.material);
 expect(animals.drawn).toBe(0);
 mesh.dispose();animals.setDistance(0);expect(animals.rehearse()).toBeUndefined();
 animals.dispose();root.dispose();material.dispose();
});

it('keeps ordinary roadside objects visible when the near edge of their part is in range',()=>{
 const material=new LandThingsMaterial(scene),camera=new FreeCamera('part-range',new Vector3(-100,1,0),scene);
 try{
  material.setDistance(1000,420);
  for(const small of [true,false]){
   const out=new ThingBuilder(),dist=small?740:1350;
   for(const x of [80,dist]){out.begin(x,0,small);out.box(x,0,0,4,2,2,0,[80,80,80],[80,80,80],FACE.plain,.5,0,0);}
   const parts=out.finish();expect(parts).toHaveLength(1);expect(parts[0]!.firm).toBe(0);
   const mesh=material.tilePart('ordinary-part',parts[0]!);mesh.computeWorldMatrix(true);
   const range=small?420:1000;
   camera.position.set(small?-100:-450,1,0);camera.computeWorldMatrix();
   expect(camera.position.x*-1+80).toBeLessThan(range);
   expect(mesh.getBoundingInfo().boundingSphere.centerWorld.subtract(camera.globalPosition).length()).toBeGreaterThan(range);
   expect(mesh.getLOD(camera)).toBe(mesh);
   camera.position.set(-3000,1,0);camera.computeWorldMatrix();
   expect(mesh.getLOD(camera)).toBeNull();
   mesh.dispose();
  }
 }finally{camera.dispose();material.dispose();}
});
