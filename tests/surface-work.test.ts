/** Work and invariants of the surface plugins (G15, G16). No GPU timings are inferred from these counters. */
import { afterAll, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Scene } from '@babylonjs/core/scene';
import { SurfaceArt, groundSeason, landRegion, lookLike, type SurfaceKind } from '../src/render/look/surface-look';

const engine = new NullEngine(), scene = new Scene(engine);
afterAll(() => { scene.dispose(); engine.dispose(); });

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
