import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { TREE_FILES } from '../src/render/generated/trees';
import { fillTree, Forest } from '../src/render/look/forest';
import { FOREST_SPECIES } from '../src/world/forest-mix';

const bytes = Uint8Array.from(readFileSync('public' + TREE_FILES['near-models'].url)).buffer;
const ground = { lon: -120, lat: 51, seaOffsetM: 100 };
it('keeps the far tree pictures when the near geometry arrives before both atlases, then recovers standing still', async () => {
 const engine = new NullEngine(), scene = new Scene(engine), forest = new Forest(scene, new TransformNode('root', scene), async () => bytes);
 try {
  const eye = new Vector3(0, 3, 0), sun = new Vector3(.2, -.7, .3);
  const tree = fillTree(Float32Array.of(0, 0, 8, 21, FOREST_SPECIES.indexOf('paper-birch') + .13), 0, ground);
  const update = () => forest.update(eye, Vector3.Zero(), eye, false, 0, .3, sun);
  forest.setPlanted([tree]); forest.setDetail(0); update();
  expect(forest.state.nearReachM).toBe(0);
  forest.setDetail(5);
  let colourReady = false, shapeReady = false, shaderReady = false;
  const check = forest.nearMaterial.isReadyForSubMesh.bind(forest.nearMaterial);
  vi.spyOn(forest.nearMaterial, 'isReadyForSubMesh').mockImplementation((...args) => shaderReady && check(...args));
  vi.spyOn(forest.state.nearColour!, 'isReady').mockImplementation(() => colourReady);
  vi.spyOn(forest.state.nearShape!, 'isReady').mockImplementation(() => shapeReady);
  await forest.nearReady;
  update(); // Binary is present, neither atlas has arrived.
  expect(forest.state.nearReachM).toBe(0);
  expect(forest.hasModel(tree)).toBe(false);
  expect(forest.meshes[0]!.isEnabled()).toBe(true);
  colourReady = true; for (let i = 0; i < 120; i++) update();
  expect(forest.state.nearReachM).toBe(0); // shape stalls or fails indefinitely
  expect(forest.hasModel(tree)).toBe(false);
  shapeReady = true; update(); // no camera movement or quality change
  expect(forest.hasModel(tree)).toBe(true);
  expect(forest.state.nearReachM).toBe(0); // Near model selected but shader still compiling
  shaderReady = true;
  await vi.waitFor(() => { update(); expect(forest.state.nearReachM).toBeGreaterThan(10); });
  shapeReady = false; update(); // active texture lost after graphics device restoration
  expect(forest.state.nearReachM).toBe(0);
  expect(forest.meshes[0]!.isEnabled()).toBe(true);
  shapeReady = true;
  await vi.waitFor(() => { update(); expect(forest.state.nearReachM).toBeGreaterThan(10); });
 } finally {
  forest.dispose(); scene.dispose(); engine.dispose(); vi.restoreAllMocks();
 }
});
