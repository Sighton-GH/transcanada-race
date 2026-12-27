import { afterEach, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { Forest, farCards, fillTree } from '../src/render/look/forest';
import { FOREST_SPECIES } from '../src/world/forest-mix';
import { changedTrees, landFalls } from '../src/world/tree-fall';

const ground = { lon: -122, lat: 49.4, seaOffsetM: 42 };
let engine: NullEngine;
afterEach(() => {
  landFalls.clear(); changedTrees(); vi.restoreAllMocks(); engine?.dispose();
});

function woods(count: number) {
  engine = new NullEngine();
  const scene = new Scene(engine), parent = new TransformNode('root', scene);
  const forest = new Forest(scene, parent, async () => new ArrayBuffer(0));
  const list = new Float32Array(count * 5);
  for (let i = 0; i < count; i++) {
    list.set([120000 + 11 * i, 120 + i % 4, -35000 + i % 13, 16, FOREST_SPECIES.indexOf('paper-birch') + .32], i * 5);
  }
  forest.setDetail(5);
  forest.addTile('oak', list, ground);
  vi.spyOn(performance, 'now').mockReturnValue(0);
  const frame = () => forest.update(Vector3.Zero(), Vector3.Zero(), Vector3.Zero(), false, 0, 0, Vector3.Up());
  const batches = () => scene.meshes.filter(m => m.name.startsWith('forest-tile-') && m.isEnabled());
  return { forest, list, frame, batches, parent };
}

it('draws one mesh per populated tile and uploads only each new part after the initial allocation (G16)', () => {
  const { forest, list, frame, batches, parent } = woods(103);
  const uploads = vi.spyOn(engine, 'updateDynamicVertexBuffer');
  frame();
  expect(forest.counts.fill).toBe(82); // First eight tenths of an uneven list.
  expect(batches()).toHaveLength(1);
  const mesh = batches()[0]!;
  expect(mesh.subMeshes).toHaveLength(1);
  expect(mesh.subMeshes[0]!.indexCount).toBe(82 * 6);
  uploads.mockClear();
  frame();
  expect(forest.counts.fill).toBe(103);
  expect(batches()).toEqual([mesh]);
  expect(mesh.subMeshes[0]!.indexCount).toBe(103 * 6);
  const updates = uploads.mock.calls.filter(([buffer]) => buffer === mesh.getVertexBuffer('treeSize')!.getBuffer());
  expect(updates.map(([, data, offset]) => [offset, (data as Float32Array).length])).toEqual([[82 * 64, 10 * 16], [92 * 64, 11 * 16]]);
  const cards = farCards(Array.from({ length: 103 }, (_, i) => fillTree(list, i, ground)), 'summer', mesh.position);
  expect(mesh.getVerticesData('treeSize')).toEqual(cards.size);
  expect(mesh.getVerticesData('position')).toEqual(cards.position);
  expect(mesh.getVerticesData('treeLook')).toEqual(cards.dress);
  expect(mesh.getVerticesData('treeTone')).toEqual(cards.tone);
  expect(mesh.getIndices()).toEqual(cards.indices);
  parent.position.x -= 120000; parent.computeWorldMatrix(true); mesh.computeWorldMatrix(true);
  expect(mesh.getBoundingInfo().boundingBox.maximumWorld.x).toBeCloseTo(cards.box.max[0]!, 3);
  uploads.mockClear(); frame(); expect(uploads).not.toHaveBeenCalled();
  forest.removeTile('oak');
  expect(mesh.isDisposed()).toBe(true); expect(forest.counts.fill).toBe(0);
  forest.dispose();
});

it('keeps the last part’s fall in its own slot through seasonal and quality changes (G15, G29)', () => {
  const { forest, list, frame, batches } = woods(31);
  frame(); frame();
  const sizes = () => Array.from(batches()[0]!.getVerticesData('treeSize')!).filter((_, i) => i % 16 === 1);
  const standing = sizes(); expect(standing).toHaveLength(31);
  landFalls.set(list, new Map([[29, { dx: 1, dz: 0, seconds: 1, angle: Math.PI / 2 }]]));
  changedTrees(); frame();
  const down = sizes();
  expect(down[29]).toBeLessThan(0);
  expect(down.slice(0, 29)).toEqual(standing.slice(0, 29)); expect(down[30]).toBe(standing[30]);
  const summer = batches()[0]!.getVerticesData('treeSize')![2];
  forest.setLook('winter', ground.lon, ground.lat); frame();
  expect(batches()[0]!.getVerticesData('treeSize')![2]).not.toBe(summer);
  expect(sizes()).toEqual(down);
  forest.setDetail(2); frame();
  expect(sizes()).toEqual(standing.slice(0, 9));
  forest.setDetail(5); frame(); frame();
  expect(batches()).toHaveLength(1); expect(sizes()).toEqual(down);
  forest.setDetail(0); frame(); expect(batches()).toHaveLength(0);
  forest.dispose();
});
