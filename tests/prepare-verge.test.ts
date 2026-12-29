import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { prepareVerge, prepareVergeCards } from '../src/render/prepare-verge';

it('prepares one shadow-receiving blade layout at a bare bridge and releases it after the draw', () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  try {
    const verge = {bladeMaterial: new StandardMaterial('blades',scene)};
    expect(prepareVerge(scene,verge,0)).toBeNull();
    const sample = prepareVerge(scene,verge,5)!;
    expect(sample.material).toBe(verge.bladeMaterial);
    expect(sample.receiveShadows && sample.alwaysSelectAsActiveMesh).toBe(true);
    expect(sample.thinInstanceCount).toBe(1);
    // No mirror draws a blade, so none builds its shader.
    expect(sample.metadata).toEqual({notInMirrors: true});
    expect(sample.getVerticesDataKinds()).toEqual(expect.arrayContaining(['position','bladeAt','treeSpot','treeLook','treeTone','world0']));
    expect(prepareVerge(scene,verge,5)).toBeNull();
    sample.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toContain(verge.bladeMaterial);
  } finally { scene.dispose(); engine.dispose(); }
});

it('G16 prepares the grass cards of a mirror that starts with none in it, on the levels that have cards', () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  try {
    const verge = {material: new StandardMaterial('cards',scene)};
    expect(prepareVergeCards(scene,verge,1)).toBeNull();
    const sample = prepareVergeCards(scene,verge,2)!;
    expect(sample.material).toBe(verge.material);
    expect(sample.receiveShadows && sample.alwaysSelectAsActiveMesh).toBe(true);
    // The layout of the cards along the road: a pipeline is made for each layout.
    expect(sample.getVerticesDataKinds().sort()).toEqual(['position','treeLook','treeSize','treeSpot','treeTone']);
    expect(sample.getIndices()).toBeInstanceOf(Uint16Array);
    sample.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toContain(verge.material);
  } finally { scene.dispose(); engine.dispose(); }
});
