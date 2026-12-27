import { afterEach, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { LAND_COVER, LAND_PLACE } from '../src/render/land-shader';
import { leaveOut } from '../src/render/pass-lists';
import { prepareFarTerrain } from '../src/render/prepare-far-terrain';

const engines: NullEngine[] = [];
afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); });

function setup() {
  const engine = new NullEngine();
  engines.push(engine);
  const scene = new Scene(engine);
  const material = new StandardMaterial('far-terrain-ground', scene);
  const occluderMaterial = new StandardMaterial('far-terrain-occluder', scene);
  occluderMaterial.disableColorWrite = true;
  occluderMaterial.disableLighting = true;
  const forest = { material: new StandardMaterial('hill-forest', scene) };
  forest.material.diffuseTexture = RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene);
  const land = { material, occluderMaterial, forest, farLayerMask: 0x10000000, nearLayerMask: 0x0fffffff };
  return { scene, land };
}

it('leaves a scene without a far view untouched', () => {
  const { scene, land } = setup();
  const release = prepareFarTerrain(scene, land);
  expect(scene.meshes).toHaveLength(0);
  release();
});

it('draws land on the far target and depth on the main pass before any real tiles arrive', async () => {
  const { scene, land } = setup();
  const main = new FreeCamera('main', Vector3.Zero(), scene);
  const far = new FreeCamera('far', Vector3.Zero(), scene);
  scene.activeCamera = main;
  far.layerMask = land.farLayerMask;
  const target = new RenderTargetTexture('far-view', 16, scene);
  target.activeCamera = far;
  target.renderList = [];
  scene.customRenderTargets.push(target);
  leaveOut(target, () => false);
  // Simulate the atmosphere refreshing its list during preparation.
  scene.onBeforeRenderObservable.add(() => { target.renderList = []; });
  const release = prepareFarTerrain(scene, land);
  const ground = scene.meshes.find(m => m.material === land.material)!;
  const depth = scene.meshes.find(m => m.material === land.occluderMaterial)!;
  if (!(ground instanceof Mesh && depth instanceof Mesh)) throw new Error('Missing warmup samples');
  expect(ground.getVerticesDataKinds().sort()).toEqual([LAND_COVER, LAND_PLACE, 'normal', 'position'].sort());
  expect(depth.getVerticesDataKinds()).toEqual(['position']);
  expect(depth.metadata.farOccluder).toBe(true);
  const draws: string[] = [];
  land.material.onBindObservable.add(() => draws.push('ground'));
  land.occluderMaterial.onBindObservable.add(() => draws.push('depth'));
  scene.render();
  await scene.whenReadyAsync(true);
  draws.length = 0;
  scene.render();
  expect(draws).toEqual(['ground', 'depth']);
  expect(target.renderList).toHaveLength(1);
  expect(target.renderList?.[0]).toBe(ground);
  release();
  expect(scene.meshes).toHaveLength(0);
  expect(target.renderList).toHaveLength(0);
  expect(scene.materials).toContain(land.material);
  expect(scene.materials).toContain(land.occluderMaterial);
});

it('includes the forest card layout on the far pass only when its atlas has been painted', async () => {
  const { scene, land } = setup();
  new FreeCamera('main', Vector3.Zero(), scene);
  const target = new RenderTargetTexture('far-view', 16, scene);
  target.activeCamera = new FreeCamera('far', Vector3.Zero(), scene);
  target.activeCamera.layerMask = land.farLayerMask;
  target.renderList = [];
  scene.customRenderTargets.push(target);
  const dormant = prepareFarTerrain(scene, land);
  expect(scene.meshes.some(m => m.material === land.forest.material)).toBe(false);
  dormant();

  // NullEngine has no GPU upload to mark the atlas ready.
  land.forest.material.diffuseTexture!.getInternalTexture()!.isReady = true;
  const release = prepareFarTerrain(scene, land);
  const card = scene.meshes.find(m => m.material === land.forest.material);
  if (!(card instanceof Mesh)) throw new Error('Missing forest warmup sample');
  expect(card.getVerticesDataKinds().sort()).toEqual(['position', 'normal', 'uv', LAND_PLACE, 'hillCard'].sort());
  expect(card.alwaysSelectAsActiveMesh).toBe(true);
  expect(card.getIndices()).toBeInstanceOf(Uint32Array);
  expect(target.renderList).toContain(card);
  const draws: string[] = [];
  land.forest.material.onBindObservable.add(() => draws.push(scene.activeCamera!.name));
  scene.render();
  await scene.whenReadyAsync(true);
  draws.length = 0;
  scene.render();
  expect(draws).toEqual(['far']);
  release();
  expect(target.renderList).toHaveLength(0);
  expect(scene.meshes).toHaveLength(0);
});
