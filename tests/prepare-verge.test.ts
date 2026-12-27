import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { prepareVerge } from '../src/render/prepare-verge';

it('prepares one shadow-receiving blade layout at a bare bridge and releases it after the draw', () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  try {
    const verge = {bladeMaterial: new StandardMaterial('blades',scene)};
    expect(prepareVerge(scene,verge,0)).toBeNull();
    const sample = prepareVerge(scene,verge,5)!;
    expect(sample.material).toBe(verge.bladeMaterial);
    expect(sample.receiveShadows && sample.alwaysSelectAsActiveMesh).toBe(true);
    expect(sample.thinInstanceCount).toBe(1);
    expect(sample.getVerticesDataKinds()).toEqual(expect.arrayContaining(['position','bladeAt','treeSpot','treeLook','treeTone','world0']));
    expect(prepareVerge(scene,verge,5)).toBeNull();
    sample.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toContain(verge.bladeMaterial);
  } finally { scene.dispose(); engine.dispose(); }
});
