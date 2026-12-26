import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Frustum } from '@babylonjs/core/Maths/math.frustum';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { TREE_FILES } from '../src/render/generated/trees';
import { fillTree, Forest, mirrorTrees } from '../src/render/look/forest';
import { FOREST_SPECIES } from '../src/world/forest-mix';
import { changedTrees, falls } from '../src/world/tree-fall';

const bytes = Uint8Array.from(readFileSync('public' + TREE_FILES['near-models'].url)).buffer;
const ground = { lon: -120, lat: 51, seaOffsetM: 100 };
let engine: NullEngine;
afterEach(() => { vi.restoreAllMocks(); engine?.dispose(); });

async function sceneWithTrees() {
  engine = new NullEngine();
  const scene = new Scene(engine), parent = new TransformNode('root', scene);
  const eye = new Vector3(0, 3, 0), camera = new FreeCamera('main', eye, scene);
  const forest = new Forest(scene, parent, async () => bytes);
  const origin = new Vector3(120000, 60, -80000);
  parent.position.copyFrom(origin).negateInPlace();
  const trees = [[0, 55], [0, -55], [0, -70], [65, 0], [-65, 0]].map(([x, z]) => {
    const list = Float32Array.of(origin.x + x, origin.y, origin.z + z, 21, FOREST_SPECIES.indexOf('paper-birch') + .13);
    return { ...fillTree(list, 0, ground), source: {} };
  });
  forest.setDetail(5); await forest.nearReady;
  forest.setPlanted(trees);
  const draw = (single: boolean) => {
    forest.singleView = single;
    forest.update(eye, origin, eye, false, 0, .3, new Vector3(.2, .7, .3));
    scene.onBeforeRenderObservable.notifyObservers(scene);
  };
  draw(false);
  const source = scene.meshes.find(m => m.isEnabled() && m.name.startsWith('forest-near-')) as Mesh;
  const view = (mirror: BaseTexture, x: number, z: number) => {
    const v = Matrix.LookAtLH(eye, new Vector3(x, 3, z), Vector3.Up()), p = Matrix.PerspectiveFovLH(.5, 1, .1, 300);
    return mirrorTrees(source, mirror, eye, Frustum.GetPlanes(v.multiply(p))) as Mesh | null;
  };
  const positions = (mesh: Mesh) => mesh.thinInstanceGetWorldMatrices().map(m => [m.m[12]! - origin.x, m.m[14]! - origin.z]).sort((a, b) => a[1] - b[1]);
  return { scene, forest, camera, source, trees, draw, view, positions };
}

it('uses one stable visible subset per cropped mirror without changing the forward draw or duplicating tree geometry (G15, G16)', async () => {
  const { scene, forest, camera, source, draw, view, positions } = await sceneWithTrees();
  const rear = new BaseTexture(scene), side = new BaseTexture(scene), meshes = scene.meshes.length;
  const indices = source.geometry!.getIndexBuffer()!, references = indices.references;
  expect(source.thinInstanceCount).toBe(5);
  expect(view(rear, 0, -1)).toBe(source); // Rehearsal uses the whole stand.
  camera.setTarget(new Vector3(0, 3, 1));
  draw(true);
  const back = view(rear, 0, -1)!, right = view(side, 1, 0)!;
  expect(scene.meshes.length).toBe(meshes);
  expect(positions(back)).toEqual([[0, -70], [0, -55]]);
  expect(positions(right)).toEqual([[65, 0]]);
  expect(positions(source)).toEqual([[0, 55]]);
  expect(source.thinInstanceCount + right.thinInstanceCount + back.thinInstanceCount).toBe(4);
  for (const mesh of [back, right]) {
    expect(mesh.material).toBe(source.material);
    expect(mesh.geometry!.getIndexBuffer()).toBe(indices);
    expect(mesh.subMeshes[0]!.indexCount).toBe(source.subMeshes[0]!.indexCount);
    for (const kind of ['position', 'normal', 'treeAt', 'treePart']) {
      expect(mesh.getVertexBuffer(kind)!.getBuffer()).toBe(source.getVertexBuffer(kind)!.getBuffer());
    }
    expect(mesh.getVertexBuffer('world0')!.getBuffer()).not.toBe(source.getVertexBuffer('world0')!.getBuffer());
  }
  expect(right.getVertexBuffer('world0')!.getBuffer()).not.toBe(back.getVertexBuffer('world0')!.getBuffer());
  const updates = vi.spyOn(right, 'thinInstancePartialBufferUpdate');
  expect(view(side, 1, 0)).toBe(right); expect(updates).not.toHaveBeenCalled();
  expect(view(side, -1, 0)).toBe(right);
  expect(positions(right)).toEqual([[-65, 0]]);
  expect(positions(back)).toEqual([[0, -70], [0, -55]]);
  expect(view(side, 1, -1)).toBeNull();
  rear.dispose(); expect(back.isDisposed()).toBe(true);
  side.dispose(); expect(right.isDisposed()).toBe(true);
  expect(indices.references).toBe(references);
  draw(false); expect(source.thinInstanceCount).toBe(5);
  forest.dispose(); scene.dispose();
});

it('keeps trees concealed from the driver available in the mirror, including a fall during the same selection', async () => {
  const { scene, forest, camera, source, trees, draw, view, positions } = await sceneWithTrees();
  const mirror = new BaseTexture(scene);
  camera.fov = .3; camera.setTarget(new Vector3(1, 3, 1));
  draw(true); expect(source.isVisible).toBe(false);
  const back = view(mirror, 0, -1)!;
  expect(positions(back)).toEqual([[0, -70], [0, -55]]);
  falls.set(trees[1]!.source, { angle: Math.PI / 2, dx: 1, dz: 0, seconds: 1 }); changedTrees();
  draw(true);
  expect(view(mirror, 0, -1)).toBe(back);
  const fallen = back.thinInstanceGetWorldMatrices().filter(m => Math.abs(m.m[5]!) < .01);
  expect(fallen).toHaveLength(1);
  expect(fallen[0]!.m[14]).toBe(-80055);
  forest.dispose(); expect(back.isDisposed()).toBe(true);
  mirror.dispose(); scene.dispose();
});
