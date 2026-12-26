/** G15/G16. Count the work shared across lit materials, frames and streaming updates. */
import { afterEach, describe, expect, it } from 'vitest';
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
