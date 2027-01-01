/** G15/G16. Count the work shared across lit materials, frames and streaming updates. */
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { LAMP_CAPACITY, LIGHT_UNIFORMS, SceneLight } from '../src/render/look/scene-light';
import { SkyDome } from '../src/render/look/sky-dome';

let engine: NullEngine;
afterEach(() => engine?.dispose());
function fixture() {
  engine = new NullEngine();
  const scene = new Scene(engine);
  SceneLight.of(scene);
  return scene;
}

describe('shared lighting shaders', () => {
  it('packs the nine light vectors together once per material per frame without touching adjacent uniforms', () => {
    const scene = fixture(), light = SceneLight.of(scene);
    const plugin = new StandardMaterial('asphalt', scene).pluginManager!.getPlugin('SceneLight')!;
    Object.defineProperty(engine, 'supportsUniformBuffers', { value: true });
    const u = new UniformBuffer(engine);
    u.addUniform('before', [1, 2, 3, 4]);
    for (const entry of plugin.getUniforms()!.ubo!) u.addUniform(entry.name, entry.size!);
    u.addUniform('after', [5, 6, 7, 8]); u.create();
    const writes = vi.spyOn(u, 'updateUniform'), pictures = vi.spyOn(u, 'setTexture').mockImplementation(() => {});
    const bind = () => plugin.bindForSubMesh(u, scene, engine, null!);
    light.setLamps([{ kind: 'head', x: 1, y: 2, z: 3, range: 120, colour: [.8, .7, .6] }]);
    light.setTunnels([{ ax: 4, ay: 5, az: 6, halfWidthM: 3, bx: 7, by: 8, bz: 9, heightM: 5, from: 20, to: 45, length: 90, lining: 'canyon' }]);
    light.timeS = 14.5; light.upload();
    for (let i = 0; i < 40; i++) bind();
    expect(writes).toHaveBeenCalledTimes(1); expect(pictures).toHaveBeenCalledTimes(40);
    const packed = [ .4, .8, .2, 0, ...light.sun, 1, ...light.sky, 1, ...light.ground, 0, ...light.haze, light.hazePerM,
      ...light.glare, 0, 0, 0, 0, 14.5, ...light.reach, 0, 0, 0, 0 ];
    expect(u.getData()).toEqual(Float32Array.of(1, 2, 3, 4, ...packed, 5, 6, 7, 8));
    const table: Float32Array = Reflect.get(light, 'data');
    const row = (i: number) => table.slice(i * LAMP_CAPACITY * 4, i * LAMP_CAPACITY * 4 + 4);
    expect(row(0)).toEqual(Float32Array.of(1, 2, 3, 120)); expect(row(1)).toEqual(Float32Array.of(0, -1, 0, .5));
    expect(row(2)).toEqual(Float32Array.of(.8, .7, .6, Math.cos(Math.PI / 6))); expect(row(3)).toEqual(Float32Array.of(2, 0, 0, 0));
    expect(row(4)).toEqual(Float32Array.of(4, 5, 6, 3)); expect(row(5)).toEqual(Float32Array.of(7, 8, 9, 5));
    expect(row(6)).toEqual(Float32Array.of(20, 45, 90, 2));
    const names: string[] = [], values: number[] = [];
    light.bind({ updateFloat4(name: string, ...rgba: number[]) { names.push(name); values.push(...rgba); }, setTexture() {} } as unknown as UniformBuffer);
    expect(names).toEqual(LIGHT_UNIFORMS); expect(new Float32Array(values)).toEqual(new Float32Array(packed));
    light.setLamps([]); light.setTunnels([]); light.timeS = 15; light.upload(); bind();
    expect(writes).toHaveBeenCalledTimes(2); expect(u.getData()[11]).toBe(0); expect(u.getData()[15]).toBe(0); expect(u.getData()[31]).toBe(15);
    u.dispose();
  });
  it('keeps every half float in the sky while measuring the air only once per distinct elevation and once toward the sun', () => {
    const sky = new SkyDome(fixture());
    // SHA-256 of the complete 48 x 40 RGBA tables with the darker night floor, calculated independently per ray using skyRadiance.
    const cases = [
      [{ x: .48, y: .8, z: .36 }, 1.06, 0, 'f3b499d7501fb96859004f8f40b165145dc8eb0d1aa42262e516d4be1f1c8042'],
      [{ x: .96, y: .08, z: -.268 }, 1.1, .22, '2c336caa4b66d297580f2ec41abb18c511b009853800a92c512cdd445b67f017'],
      [{ x: .1, y: -.82, z: .563 }, 1.4, .85, 'd9c21d718d412c53429d729b2ded2e2ec6490d011887fc019cc582e8899dd522'],
      [{ x: 0, y: 1, z: 0 }, 2.7, 1, 'f4f6b2f3a0ce5c1538856683a8faa9033046872b211787221207df238a6974d8'],
    ] as const;
    for (const [sun, turbidity, overcast, expected] of cases) {
      // airMass evaluates one arcsine per elevation. The lowest two rows both clamp to .002.
      const angle = vi.spyOn(Math, 'asin');
      try {
        sky.paint(sun, turbidity, overcast);
        expect(angle).toHaveBeenCalledTimes(40);
      } finally { angle.mockRestore(); }
      const cells: Uint16Array = Reflect.get(sky, 'cells');
      expect(createHash('sha256').update(cells).digest('hex')).toBe(expected);
    }
    sky.dispose();
  });
  it.each([0, 1] as const)('translates once per role in shader language %i, even as the materials change', language => {
    const scene = fixture(), fragment = (material: Material, plugin = 'SceneLight') => material.pluginManager!.getPlugin(plugin)!.getCustomCode('fragment', language)!;
    const codes = new Set();
    for (let tile = 0; tile < 16; tile++) {
      for (const material of [new StandardMaterial('road-sign-faces-' + tile, scene), new PBRMaterial('car-' + tile, scene)]) {
        // Babylon asks on plugin registration and again for each insertion point.
        for (let i = 0; i < 6; i++) codes.add(fragment(material));
      }
    }
    expect(codes.size).toBe(2);
    const sky = new SkyDome(scene), skyCode = fragment(sky.material, 'SkyDome');
    expect(fragment(sky.material, 'SkyDome')).toBe(skyCode);
    expect(skyCode.CUSTOM_FRAGMENT_DEFINITIONS).toContain(language ? 'textureSampleLevel(' : 'textureLod(');
    sky.dispose();

    const plain = (name: string) => fragment(new StandardMaterial(name, scene));
    const ordinary = plain('building'), sign = plain('road-sign-faces-9'), reflector = plain('reflector'), road = plain('asphalt'), river = plain('river-water');
    expect(ordinary.CUSTOM_FRAGMENT_MAIN_BEGIN).toContain(language ? 'scene.vEyePosition' : 'vEyePosition');
    expect(ordinary.CUSTOM_FRAGMENT_BEFORE_FOG).not.toContain('slBent');
    expect(plain('carriageway-lines').CUSTOM_FRAGMENT_MAIN_BEGIN).toContain('slRetro=.35;');
    expect(reflector.CUSTOM_FRAGMENT_MAIN_BEGIN).toContain('slRetro=.13;');
    expect(reflector.CUSTOM_FRAGMENT_BEFORE_FOG).toContain('slToLinear(emissiveColor)');
    expect(sign.CUSTOM_FRAGMENT_BEFORE_FOG).toContain('slPaint*.03');
    expect(plain('asphalt-minimum').CUSTOM_FRAGMENT_BEFORE_FOG).toContain('slToLinear(baseColor.xyz)*diffuseColor');
    expect(road.CUSTOM_FRAGMENT_BEFORE_FOG).toContain('slN.y*(.02+.55*slBent');
    expect(river.CUSTOM_FRAGMENT_BEFORE_FOG).toContain('.03+.72*slBent');
    expect(fragment(new PBRMaterial('carriageway-lines', scene)).CUSTOM_FRAGMENT_MAIN_BEGIN).toContain('slRetro=.35;');
  });
});

it('scatters the incident lamp colour only within its beam and reach (G15)', () => {
  const light = SceneLight.of(fixture());
  light.setLamps([{ kind: 'head', x: 0, y: 1, z: 0, dx: 0, dy: 0, dz: 1,
    range: 20, inner: .12, outer: 1.12, colour: [10, 5, 0] }]);
  const sample = (z: number) => {
    const rgb = new Float32Array(3);
    light.scatterAt(0, 1, z, rgb, 0);
    return Array.from(rgb);
  };
  const lit = sample(4);
  expect(lit[0]).toBeGreaterThan(0);
  expect(lit[0]).toBeCloseTo(2 * lit[1]!);
  expect(lit[2]).toBe(0);
  expect(sample(-4)).toEqual([0, 0, 0]);
  expect(sample(21)).toEqual([0, 0, 0]);
  light.setLamps([]);
  expect(sample(4)).toEqual([0, 0, 0]);
});

it('keeps the glow of a town on the night sky through a gap in its street lights, and lets it go slowly', () => {
  const engine = new NullEngine(), scene = new Scene(engine), light = SceneLight.of(scene);
  const street = Array.from({ length: 9 }, (_, i) => ({ kind: 'spot' as const, x: i * 30, y: 9, z: 6, dx: 0, dy: -1, dz: 0, range: 30, colour: [1, .8, .5] as [number, number, number] }));
  light.setLamps(street); expect(light.townGlow).toBe(1);
  // Half a kilometre without a lamp at 100 km/h, a sixtieth of a second at a time.
  let before = 1, most = 0; for (let i = 0; i < 18 * 60; i++) { light.setLamps([], 1 / 60); most = Math.max(most, before - light.townGlow); before = light.townGlow; if (i === 119) expect(before).toBeGreaterThan(.8); }
  expect(most).toBeLessThan(.002); expect(before).toBeLessThan(.4);
  light.setLamps(street, 0); expect(light.townGlow).toBe(before);
  light.setLamps([]); expect(light.townGlow).toBe(0);
  engine.dispose();
});

it('packs a distinct closed-gallery code and both shader languages suppress its side aperture',()=>{
 const scene=fixture(),light=SceneLight.of(scene),material=new StandardMaterial('asphalt',scene);
 const piece={ax:1,ay:2,az:3,bx:4,by:5,bz:6,halfWidthM:5,heightM:6,from:0,to:20,length:100,lining:'shed' as const};
 light.setTunnels([{...piece,openSide:-1},{...piece,openSide:1},{...piece,openSide:0},{...piece,openSide:-1,slatted:true},{...piece,openSide:1,slatted:true}]);
 const data:Float32Array=Reflect.get(light,'data'),base=6*LAMP_CAPACITY*4;
 expect([data[base+3],data[base+7],data[base+11],data[base+15],data[base+19]]).toEqual([3,4,5,6,7]);
 for(const language of [0,1] as const){
  const code=Object.values(material.pluginManager!.getPlugin('SceneLight')!.getCustomCode('fragment',language)!).join('\n');
  expect(code).toMatch(/s\.w\s*>\s*2\.5\s*&&\s*\(s\.w\s*<\s*4\.5\s*\|\|\s*s\.w\s*>\s*5\.5/);
 }
});
