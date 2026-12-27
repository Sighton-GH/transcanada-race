import { expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Material } from '@babylonjs/core/Materials/material';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Verge } from '../src/render/look/verge';
import { VERGE_COLUMNS, VERGE_OFFSETS_M, VERGE_ROW_M, VERGE_STRIPS } from '../src/render/look/verge-strips';
import type { ForestState } from '../src/render/look/forest-shaders';

it('draws a whole stretch from one quad while keeping the feet local and the box on the ground after a rebase (G16)', () => {
  const engine = new NullEngine(), scene = new Scene(engine), root = new TransformNode('root', scene);
  const verge = new Verge(scene, root, {} as ForestState);
  const rows = 9, points = new Float32Array(VERGE_COLUMNS * rows * VERGE_STRIPS * 3).fill(NaN);
  const x = 120000, z = -80000;
  for (let r = 0; r < rows; r++) for (let c = 0; c < VERGE_COLUMNS; c++) {
    points.set([x + 8 + VERGE_OFFSETS_M[c]!, 10, z + r * VERGE_ROW_M], (r * VERGE_COLUMNS + c) * 3);
  }
  try {
    verge.setDetail(5);
    verge.addTile('slope', points, { lon: -123, lat: 49, seaOffsetM: 10 }, 100);
    verge.update(x, z);
    const mesh = scene.meshes.find(m => m.name === 'verge-grass') as Mesh, part = mesh.subMeshes[0]!;
    expect(verge.count).toBeGreaterThan(1000);
    expect(mesh.getTotalVertices()).toBe(4);
    expect(part.indexCount).toBe(6);
    const draw = vi.spyOn(engine, 'drawElementsType');
    mesh._processRendering(mesh, part, part.effect!, Material.TriangleFillMode, mesh._getInstancesRenderList(0), false, () => {});
    expect(draw).toHaveBeenCalledWith(Material.TriangleFillMode, 0, 6, verge.count);
    for (const key of ['treeSpot', 'treeSize', 'treeLook', 'treeTone']) {
      const buffer = mesh.getVertexBuffer(key)!;
      expect(buffer.getIsInstanced()).toBe(true);
      expect(buffer.getData()).toHaveLength(verge.count * 4);
    }
    root.position.set(-x, 0, -z);
    mesh.computeWorldMatrix(true);
    const feet = mesh.getVertexBuffer('treeSpot')!.getData() as Float32Array;
    const box = mesh.getBoundingInfo().boundingBox;
    let left = Infinity, right = -Infinity;
    for (let i = 0; i < feet.length; i += 4) {
      const offset = mesh.getWorldMatrix().m[12]! + feet[i]!;
      left = Math.min(left, offset); right = Math.max(right, offset);
    }
    expect(left).toBeGreaterThan(8); expect(right).toBeLessThan(51);
    expect(box.minimumWorld.x).toBeCloseTo(left - 1, 3);
    expect(box.maximumWorld.x).toBeCloseTo(right + 1.4, 3);
    verge.update(x + 500, z);
    expect(verge.count).toBe(0);
  } finally {
    verge.dispose(); scene.dispose(); engine.dispose();
  }
});
