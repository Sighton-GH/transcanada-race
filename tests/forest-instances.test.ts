import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { TREE_FILES } from '../src/render/generated/trees';
import { fillTree, Forest } from '../src/render/look/forest';
import { FOREST_SPECIES } from '../src/world/forest-mix';
import { changedTrees, falls } from '../src/world/tree-fall';

const bytes = Uint8Array.from(readFileSync('public' + TREE_FILES['near-models'].url)).buffer;
const ground = { lon: -120, lat: 51, seaOffsetM: 100 };
let engine: NullEngine;
afterEach(() => { vi.restoreAllMocks(); engine?.dispose(); });

it('reuses the same near model buffers as stands change, resetting all previous lean and matrix data (G16, G29)', async () => {
  engine = new NullEngine();
  const scene = new Scene(engine), forest = new Forest(scene, new TransformNode('root', scene), async () => bytes);
  forest.setDetail(5); await forest.nearReady;
  const eye = new Vector3(0, 3, 0), sun = new Vector3(.1, -.1, .5);
  const set = (n: number, x: number) => {
    const trees = Array.from({ length: n }, (_, i) => {
      const list = Float32Array.of(x, 0, 20 + i * 4, 21, FOREST_SPECIES.indexOf('paper-birch') + .13);
      return { ...fillTree(list, 0, ground), source: {} };
    });
    forest.setPlanted(trees);
    forest.update(eye, Vector3.Zero(), eye, false, 0, .3, sun);
    return trees;
  };
  const first = set(8, 5);
  const near = scene.meshes.filter(m => m.isEnabled() && m.name.startsWith('forest-near-'));
  expect(near).toHaveLength(1);
  const mesh = near[0] as Mesh;
  const initial = mesh.getVertexBuffer('world0')!.getBuffer();
  const allocations = vi.spyOn(mesh, 'thinInstanceSetBuffer'), scans = vi.spyOn(mesh, 'thinInstanceRefreshBoundingInfo');
  falls.set(first[0]!.source, { dx: 1, dz: 0, angle: Math.PI / 2, seconds: 1 }); changedTrees();
  forest.update(eye, Vector3.Zero(), eye, false, 0, .3, sun);
  expect(mesh.thinInstanceGetWorldMatrices()[0]!.m[5]).toBeCloseTo(0, 4);
  for (const n of [1, 7, 2, 8, 4]) {
    const trees = set(n, 9 + n);
    expect(mesh.thinInstanceCount).toBe(n);
    const matrices = mesh.thinInstanceGetWorldMatrices();
    expect(matrices.map(m => m.m[12])).toEqual(trees.map(t => t.x));
    expect(matrices.map(m => m.m[14])).toEqual(trees.map(t => t.z));
    expect(matrices[0]!.m[5]).toBeCloseTo(21 / 20.3, 5);
    expect(matrices[0]!.m[4]).toBe(0);
    expect(mesh.getVertexBuffer('world0')!.getBuffer()).toBe(initial);
  }
  expect(allocations).not.toHaveBeenCalled();
  expect(scans).not.toHaveBeenCalled();
  forest.dispose(); scene.dispose();
});
