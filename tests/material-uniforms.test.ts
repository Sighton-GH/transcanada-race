import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { setRoughness } from '../src/render/material-uniforms';

const engines: NullEngine[] = [];
afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); });

describe('G16/G22 material values that change on every frame', () => {
  it('changes the roughness without marking the meshes that use it, and keeps their shader', () => {
    const engine = new NullEngine(); engines.push(engine);
    const scene = new Scene(engine), material = new PBRMaterial('sea', scene), box = MeshBuilder.CreateBox('box', {}, scene);
    new FreeCamera('camera', new Vector3(0, 0, -5), scene).setTarget(Vector3.Zero());
    material.metallic = 0; material.roughness = .19; box.material = material;
    scene.render(); scene.render();
    const sub = box.subMeshes[0]!, effect = sub.effect;
    expect(effect).toBeTruthy();
    expect(sub.materialDefines!.isDirty).toBe(false);
    setRoughness(material, .2);
    expect(material.roughness).toBe(.2);
    expect(sub.materialDefines!.isDirty).toBe(false);
    // The setter this replaces does mark them, and still ends at the same shader.
    material.roughness = .21;
    expect(sub.materialDefines!.isDirty).toBe(true);
    scene.render();
    expect(sub.effect).toBe(effect);
  });
  it('sends the first value through the setter, which adds the feature to the shader', () => {
    const engine = new NullEngine(); engines.push(engine);
    const material = new PBRMaterial('plain', new Scene(engine)), mark = vi.spyOn(material as unknown as { _markAllSubMeshesAsTexturesDirty(): void }, '_markAllSubMeshesAsTexturesDirty');
    expect(material.roughness).toBeNull();
    setRoughness(material, .5);
    expect(mark).toHaveBeenCalledTimes(1);
    setRoughness(material, .6);
    expect(mark).toHaveBeenCalledTimes(1);
    expect(material.roughness).toBe(.6);
    expect(() => setRoughness(material, NaN)).toThrow('Invalid roughness');
  });
});
