/** G15/G16. Count the work shared across lit materials, frames and streaming updates. */
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { SceneLight } from '../src/render/look/scene-light';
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
  it('keeps every half float in the sky while measuring the air only once per distinct elevation and once toward the sun', () => {
    const sky = new SkyDome(fixture());
    // SHA-256 of the complete 48 x 40 RGBA tables computed at b2a1ef3 with one independent calculation per ray.
    const cases = [
      [{ x: .48, y: .8, z: .36 }, 1.06, 0, 'b9a1f46856ccb134be18179476aea8f94130a3f8c938622c79936907e9328b8a'],
      [{ x: .96, y: .08, z: -.268 }, 1.1, .22, '034ab9445284b8c39e2fb97aa65853c427257d74050f0b6ec7a9c6916e5c47a3'],
      [{ x: .1, y: -.82, z: .563 }, 1.4, .85, '1bfdc517d07d98ce9f9fd0d35a466c41a0a0b28e6d2a2f48aa11f9df4d9b3543'],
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
