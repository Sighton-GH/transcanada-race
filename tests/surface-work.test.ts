/** Work and invariants of the surface plugins (G15, G16). No GPU timings are inferred from these counters. */
import { afterAll, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Scene } from '@babylonjs/core/scene';
import { LandGround, type LandPainter } from '../src/render/land-ground';
import { LAND_LOOK, SurfaceArt, groundSeason, landRegion, lookLike, type SurfaceKind } from '../src/render/look/surface-look';
import { onLand } from '../src/world/land-place';

const engine = new NullEngine(), scene = new Scene(engine);
afterAll(() => { scene.dispose(); engine.dispose(); });

it('samples the detailed ground only where the blends can use it, with explicit gradients in both APIs', () => {
  // The near flat summer path was 18 lookups, even where none of the rock could show.
  const counts = (code: string, name: string) => (code.match(new RegExp('tex2(?:Grad)?\\(' + name + ',', 'g')) ?? []).length;
  expect(counts(LAND_LOOK, 'lookNoise')).toBe(9);
  expect(counts(LAND_LOOK, 'lookMeadow')).toBe(2);
  expect(counts(LAND_LOOK, 'lookRock')).toBe(7);
  expect(LAND_LOOK).toMatch(/if\(close>0\.\)\{[^{}]*tex2Grad\(lookMeadow,[^{}]*tex2Grad\(lookMeadow,/);
  const ledge = LAND_LOOK.slice(LAND_LOOK.indexOf('if(steep>.185||(lean>.14&&away<60.))'), LAND_LOOK.indexOf('float slope='));
  expect(counts(ledge, 'lookRock')).toBe(6);
  expect(counts(ledge.slice(ledge.indexOf('if(away<320.)')), 'lookRock')).toBe(3);
  expect(LAND_LOOK).toMatch(/if\(loose>0\.\)\{[^{}]*if\(close>0\.\)\{[^{}]*tex2Grad\(lookRock,/);
  expect(LAND_LOOK).toMatch(/if\(bare>0\.\)\{[^{}]*tex2Grad\(lookNoise,[^{}]*tex2Grad\(lookNoise,/);
  const material = new PBRMaterial('terrain', scene);
  lookLike(scene, 'land', material);
  for (const api of [0, 1]) {
    const source = material.pluginManager!.getPlugin('Surface-land')!.getCustomCode('fragment', api)!.CUSTOM_FRAGMENT_UPDATE_ALBEDO!;
    expect(source.match(/texture(?:Sample)?Grad\(look/g)).toHaveLength(11);
  }
});

describe('ground planning', () => {
  it('reuses the requested projection output with the same coordinates, including height and negative offsets', () => {
    const place = { section: 1, m: [.96, .01, -.18, -5627.123, -.026, .12, .94, 102.75] }, out = { x: 0, z: 0 };
    for (const x of [-500000, -128.01, 0, 127.99, 910234.123]) {
      const y = 123.6, z = x * -.537, point = onLand(place, x, y, z);
      expect(point).toEqual({ x: .96 * x + .01 * y - .18 * z - 5627.123, z: -.026 * x + .12 * y + .94 * z + 102.75 });
      expect(onLand(place, x, y, z, out)).toBe(out);
      expect(point).toEqual(out);
      expect(point).not.toBe(out);
    }
  });
  it('replans on crossing a section’s 128 m boundary or receiving a worker response, not every frame', () => {
    const replies: (() => void)[] = [];
    const painter: LandPainter = { ask(request, done) { replies.push(() => done({ id: request.id, levels: null })); }, dispose() {} };
    const land = new LandGround(scene, 'small', () => painter);
    const first = { section: 1, m: [1, 0, 0, 0, 0, 0, 1, 0] };
    land.know(first);
    const move = (x: number) => { land.update({ x, z: 20 }); return Reflect.get(land, 'turn'); };
    expect(move(0)).toBe(1);
    for (let x = 1; x < 128; x++) expect(move(x)).toBe(1);
    expect(move(128)).toBe(2);
    land.know(first);
    expect(move(128)).toBe(2);
    land.know({ section: 2, m: [1, 0, 0, -257, 0, 0, 1, 0] });
    // scripts/speed-drive/check.mjs projects the drive onto these same section transforms.
    const places = Reflect.get(land, 'places') as Map<number, typeof first>;
    expect([...places.values()].map(p => [p.section, onLand(p, 128, 0, 20).x])).toEqual([[1, 128], [2, -129]]);
    expect(move(128)).toBe(3);
    expect(move(129)).toBe(4);
    expect(replies).toHaveLength(3);
    replies.shift()!();
    expect(move(129)).toBe(5);
    expect(replies).toHaveLength(3);
    land.dispose();
  });
});

function counter(useUbo = true) {
  const writes: string[] = [], textures: string[] = [];
  const buffer = {
    useUbo, updateFloat4(name: string) { writes.push(name); }, setTexture(name: string) { textures.push(name); },
  } as unknown as UniformBuffer;
  return {
    bind(plugin: MaterialPluginBase) {
      writes.length = textures.length = 0;
      plugin.bindForSubMesh(buffer, scene, engine, null!);
      return { writes, textures };
    },
  };
}

describe('surface bindings', () => {
  it('binds only textures used by the shader and never resends unchanged UBO values during a frame', () => {
    const counts: Record<SurfaceKind, [number, number]> = { road: [1, 1], land: [2, 4], stone: [1, 2], concrete: [1, 1], barrier: [1, 1] };
    for (const kind of Object.keys(counts) as SurfaceKind[]) for (const full of [false, true]) {
      const material = full ? new PBRMaterial(kind, scene) : new StandardMaterial(kind, scene);
      lookLike(scene, kind, material);
      const plugin = material.pluginManager!.getPlugin('Surface-' + kind)!, draw = counter();
      const names: string[] = [];
      plugin.getSamplers(names);
      expect(names).toHaveLength(counts[kind][Number(full)]!);
      for (const language of [0, 1]) {
        const source = plugin.getCustomCode('fragment', language)!;
        const look = source.CUSTOM_FRAGMENT_UPDATE_ALBEDO ?? source.CUSTOM_FRAGMENT_UPDATE_DIFFUSE!;
        const used = [...look.matchAll(/(?:texture(?:Lod|Grad)?|textureSample(?:Level|Grad)?)\((look\w+),/g)].map(m => m[1]!);
        expect(new Set(used)).toEqual(new Set(names));
      }
      expect(draw.bind(plugin).textures).toEqual(names);
      for (let i = 0; i < 20; i++) expect(draw.bind(plugin)).toEqual({ textures: names, writes: [] });
    }
  });
  it('refreshes the right UBO values as the surface changes, and always updates loose uniforms', () => {
    const land = new PBRMaterial('land', scene), art = SurfaceArt.of(scene);
    lookLike(scene, 'land', land);
    const plugin = land.pluginManager!.getPlugin('Surface-land')!, draw = counter(), loose = counter(false);
    const all = ['lookLevel', 'lookNature', 'lookRock3', 'lookUp'];
    expect(draw.bind(plugin).writes).toEqual(all);
    art.season = groundSeason('autumn');
    expect(draw.bind(plugin).writes).toEqual(['lookNature']);
    art.region = landRegion({ lat: 50.7, lon: -120.4, heightM: 300 });
    expect(draw.bind(plugin).writes).toEqual(['lookNature', 'lookRock3']);
    art.up.x = .05;
    expect(draw.bind(plugin).writes).toEqual(['lookUp']);
    art.detail++;
    expect(draw.bind(plugin).writes).toEqual(['lookLevel']);
    expect(counter().bind(plugin).writes).toEqual(all);
    for (let i = 0; i < 2; i++) expect(loose.bind(plugin).writes).toEqual(all);
  });
  it('reads the new pavement scale after a texture transform changes', () => {
    const road = new PBRMaterial('road', scene), scan = new Texture(null, scene), draw = counter();
    road.albedoTexture = scan;
    lookLike(scene, 'road', road);
    const plugin = road.pluginManager!.getPlugin('Surface-road')!;
    expect(draw.bind(plugin).writes).toEqual(['lookLevel', 'lookTile']);
    expect(draw.bind(plugin).writes).toEqual([]);
    scan.uScale = 3 / 2.1;
    expect(draw.bind(plugin).writes).toEqual(['lookTile']);
  });
});

it('forgets blank land replies outside the working set even when the texture still has free slots',()=>{
 const land=new LandGround(scene,'small',()=>({
  ask(request,done){done({id:request.id,levels:null});},dispose(){}
 }));
 try{
  land.know({section:1,m:[1,0,0,0,0,0,1,0]});
  land.update({x:0,z:20});
  expect(land.diagnostics.squares).toBeGreaterThan(0);
  land.update({x:1e7,z:20});
  expect(land.diagnostics.squares).toBe(0);
 }finally{land.dispose();}
});


it('retries an incomplete ground paint while stationary without retrying immediately',()=>{
 let now=0;const tick=vi.spyOn(performance,'now').mockImplementation(()=>now);
 const keys:string[]=[],replies:(()=>void)[]=[];let first='';
 const land=new LandGround(scene,'small',()=>({
   ask(request,done){const key=[request.section,request.size,request.i,request.j].join(':');keys.push(key);first||=key;replies.push(()=>done({id:request.id,levels:null,...(key===first&&keys.filter(k=>k===first).length===1?{retry:true}:{})}));},dispose(){}
 }));
 try{
  land.know({section:1,m:[1,0,0,0,0,0,1,0]});
  const drain=()=>{for(let i=0;i<30;i++){land.update({x:0,z:20});for(const reply of replies.splice(0))reply();}};
  drain();expect(keys.filter(k=>k===first)).toHaveLength(1);const turn=Reflect.get(land,'turn');
  now=999;drain();expect(keys.filter(k=>k===first)).toHaveLength(1);expect(Reflect.get(land,'turn')).toBe(turn);
  now=1001;drain();expect(keys.filter(k=>k===first)).toHaveLength(2);
 }finally{land.dispose();tick.mockRestore();}
});

import { MAP_PX, mapLevels } from '../src/world/land-map';

it('keeps the old ground texture when a seasonal repaint fails and retries it later',()=>{
 let now=0;const tick=vi.spyOn(performance,'now').mockImplementation(()=>now);
 const replies:(()=>void)[]=[];let first='',attempt=0;
 const {colour,detail}=MAP_PX.small;
 const levels={colour:mapLevels(new Uint8Array(colour*colour*4).fill(100),colour),detail:mapLevels(new Uint8Array(detail*detail*4).fill(100),detail)};
 const land=new LandGround(scene,'small',()=>({
   ask(request,done){const key=[request.section,request.size,request.i,request.j].join(':');first||=key;const n=key===first?++attempt:0;
    replies.push(()=>done(n===2?{id:request.id,levels:null,retry:true}:{id:request.id,levels:n?levels:null}));},dispose(){}
 }));
 try{
  land.know({section:1,m:[1,0,0,0,0,0,1,0]});
  const drain=()=>{for(let i=0;i<30;i++){land.update({x:0,z:20});for(const reply of replies.splice(0))reply();}};
  drain();expect(land.diagnostics.ready).toBe(1);expect(attempt).toBe(1);const version=land.version;
  land.setLook('winter',0,0);drain();expect(attempt).toBe(2);expect(land.diagnostics.ready).toBe(1);expect(land.version).toBe(version);
  now=999;drain();expect(attempt).toBe(2);
  now=1001;drain();expect(attempt).toBe(3);expect(land.diagnostics.ready).toBe(1);expect(land.version).toBe(version+1);
 }finally{land.dispose();tick.mockRestore();}
});
