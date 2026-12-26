import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Verge } from '../src/render/look/verge';
import { VERGE_COLUMNS, VERGE_OFFSETS_M, VERGE_ROW_M, VERGE_STRIPS } from '../src/render/look/verge-strips';
import type { ForestState } from '../src/render/look/forest-shaders';

it('skips distant grass tiles without revisiting their ground points, including gaps and a final short stretch (G16)', () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  const verge = new Verge(scene, new TransformNode('root', scene), {} as ForestState);
  const rows = 100, points = new Float32Array(VERGE_COLUMNS * rows * VERGE_STRIPS * 3).fill(NaN);
  // Only the last row pair has ground, and the preferred centre by the shoulder is missing.
  // Use the last strip, so an overrun would read beyond the end of the tile.
  for (let r = rows - 2; r < rows; r++) for (let c = 3; c < VERGE_COLUMNS; c++) {
    points.set([8 + VERGE_OFFSETS_M[c]!, 0, r * VERGE_ROW_M], (((VERGE_STRIPS - 1) * rows + r) * VERGE_COLUMNS + c) * 3);
  }
  let reads = 0;
  const tracked = new Proxy(points, {
    get(target, key) {
      if (typeof key === 'string' && !Number.isNaN(Number(key))) {
        if (Number(key) >= target.length) throw new Error('Read past the final grass row');
        reads++;
      }
      return Reflect.get(target, key, target);
    },
  });
  try {
    verge.setDetail(4);
    verge.addTile('slope', tracked, { lon: -123, lat: 49, seaOffsetM: 10 }, 100);
    reads = 0;
    for (let i = 0; i < 30; i++) verge.update(2, 10 * i);
    expect(reads).toBe(0);
    expect(verge.clumps).toBe(0);
    const end = VERGE_ROW_M * (rows - 1);
    for (let i = 0; i < 8; i++) verge.update(2, end);
    expect(reads).toBeGreaterThan(0);
    const clumps = verge.clumps, cards = verge.count;
    expect(clumps).toBeGreaterThan(0); expect(cards).toBeGreaterThan(0);
    reads = 0;
    for (let i = 0; i < 5; i++) verge.update(2, end + i * 5);
    expect(reads).toBe(0);
    verge.update(2, 0);
    expect(verge.clumps).toBe(0); expect(verge.count).toBe(0);
    verge.update(2, end);
    expect(verge.clumps).toBe(clumps); expect(verge.count).toBe(cards);
  } finally {
    verge.dispose(); scene.dispose(); engine.dispose();
  }
});
