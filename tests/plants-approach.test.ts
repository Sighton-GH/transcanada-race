/**
 * Follows the same trees from far off to beside the car and past it (G05/G24): a tree keeps its place, its kind and its height, it changes
 * once from the picture of the whole tree to the near model, and it is never without either.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { FOREST_LEVELS, farCards, fillTree, Forest, FILL_PARTS } from '../src/render/look/forest';
import { FILL_STRIDE } from '../src/render/look/forest-fill';
import { CHANGE, nearReachOf } from '../src/render/look/forest-shaders';
import { TREE_FILES, TREE_SHEET, TREE_TABLE } from '../src/render/generated/trees';
import { FOREST_SPECIES } from '../src/world/forest-mix';

const models = readFileSync(`public${TREE_FILES['near-models'].url}`), bytes = models.buffer.slice(models.byteOffset, models.byteOffset + models.byteLength) as ArrayBuffer;
const ground = { lon: -118, lat: 51.2, seaOffsetM: 600 }, scenes: Scene[] = [];
afterEach(() => { for (const scene of scenes) { const engine = scene.getEngine(); scene.dispose(); engine.dispose(); } scenes.length = 0; });
let seed = 7; const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; let h = seed; h = Math.imul(h ^ (h >>> 15), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
/** Woods on both sides of a straight road: open ground, then a thick stand, then thin again, as along the highway. */
function woods(): Float32Array {
  const out: number[] = [];
  for (let k = 0; k < 9000; k++) {
    const z = random() * 900 - 150, side = random() < .5 ? -1 : 1, x = side * (9 + 110 * random() ** 1.3), thick = z > 250 && z < 420 ? 1 : .22; if (random() > thick) continue;
    out.push(x, 0, z, 5 + 26 * random(), Math.floor(random() * FOREST_SPECIES.length) + random() * .999);
  }
  return Float32Array.from(out);
}
const key = (x: number, z: number) => `${x.toFixed(1)},${z.toFixed(1)}`;

describe('a tree seen from far to near', () => {
  it.each([[2, 1.4], [3, 1.4], [4, 2.8], [5, 2.8]])('stays the same tree and changes form once, at detail %i and %f m a frame', async (detail, step) => {
    const scene = new Scene(new NullEngine()); scenes.push(scene); const list = woods(), forest = new Forest(scene, new TransformNode('root', scene), async () => bytes);
    forest.setDetail(detail); forest.addTile('t', list, ground); await new Promise(done => setTimeout(done, 5));
    const drawn = Math.floor(list.length / FILL_STRIDE * Math.round(FOREST_LEVELS[detail]!.fill * FILL_PARTS) / FILL_PARTS), trees = Array.from({ length: drawn }, (_, i) => fillTree(list, i, ground));
    const eye = new Vector3(0, 3, -120), origin = { x: 0, y: 0, z: 0 }, look = () => forest.update(eye, origin, { x: 0, y: 0, z: eye.z + 8 }, false, 0, .3, { x: .3, y: .8, z: .2 });
    for (let n = 0; n < 60; n++) look();
    const modelled = () => { // What stands in the buffers of the near models: kind, place and height.
      const now = new Map<string, { kind: string; high: number }>();
      for (const mesh of scene.meshes) if (mesh.name.startsWith('forest-near-') && mesh.isEnabled()) { const m = (mesh as Mesh).thinInstanceGetWorldMatrices(); for (const w of m) now.set(key(w.m[12]!, w.m[14]!), { kind: mesh.name.slice(12), high: w.m[5]! }); }
      return now;
    };
    const was = new Map<number, boolean>(), missing: string[] = [], back: string[] = [], other: string[] = []; let changes = 0;
    for (; eye.z < 620; eye.z += step) {
      look(); const seen = modelled();
      trees.forEach((tree, i) => {
        const dz = tree.z - eye.z, far = Math.hypot(tree.x - eye.x, dz); if (far > 260) return;
        // As the shader has it (CULL in forest-shaders.ts): nearer than this the picture is gone and the model has to be there.
        const row = TREE_TABLE[tree.model]!, share = far / nearReachOf(row.heightM * tree.heightM / 20.3), near = share < forest.state.nearReachM * (CHANGE.from + CHANGE.spread * tree.own), model = seen.get(key(tree.x, tree.z));
        if (near && !model) missing.push(`${i} at ${far.toFixed(0)} m`);
        if (model && (model.kind !== row.key || Math.abs(model.high - tree.heightM / 20.3) > 1e-4)) other.push(`${i}: ${row.key} becomes ${model.kind}`);
        const before = was.get(i); was.set(i, near); if (before === undefined) return; if (near !== before) changes++;
        if (before && !near && dz > 5) back.push(`${i} at ${far.toFixed(0)} m`);
      });
    }
    expect(changes).toBeGreaterThan(100); expect([...new Set(missing)].slice(0, 5)).toEqual([]); expect([...new Set(other)].slice(0, 5)).toEqual([]);
    // Where open ground turns to thick woods all at once, a few at the edge may turn back: fewer than one change in a hundred.
    expect(back.length, back.slice(0, 5).join()).toBeLessThan(changes / 100); forest.dispose();
  });
  it('is the same model, as tall and in the same place, on the far picture', () => {
    const list = woods(), trees = Array.from({ length: 400 }, (_, i) => fillTree(list, i, ground)), anchor = { x: trees[0]!.x, y: 0, z: trees[0]!.z }, cards = farCards(trees, 'summer', anchor);
    trees.forEach((tree, i) => {
      const row = TREE_TABLE[tree.model]!, tile = Math.abs(cards.size[i * 16 + 2]!) - 1;
      expect(Math.floor(tile / 2)).toBe(tree.model); expect(tile).toBeLessThan(TREE_SHEET.species * 2); expect(cards.size[i * 16 + 1]).toBeCloseTo(row.heightM * tree.heightM / 20.3, 3);
      expect(cards.position[i * 12]! + anchor.x).toBeCloseTo(tree.x, 2); expect(cards.position[i * 12 + 2]! + anchor.z).toBeCloseTo(tree.z, 2);
    });
  });
});
