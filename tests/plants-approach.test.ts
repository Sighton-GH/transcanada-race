/**
 * Follows the same trees from far off to beside the car and past it (G05/G24): a tree keeps its place, its kind and its height, it changes
 * once from the picture of the whole tree to the near model, and it is never without either.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { changedTrees, LEAN, landFalls } from '../src/world/tree-fall';
import { solidLand } from '../src/world/solid-land';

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
    forest.setDetail(detail); forest.addTile('t', list, ground); await forest.nearReady;
    // The road approach starts after the same instanced material rehearsal as
    // the game. This test checks the steady-state geometry transition, not
    // the independently tested pending-atlas/shader startup transition.
    const release=forest.rehearseNear(), rehearsed=scene.meshes.find((m):m is Mesh=>m instanceof Mesh&&m.name.startsWith('forest-near-'));
    await vi.waitFor(()=>expect(rehearsed?.isReady(true,true)).toBe(true)); release?.();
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
  it.each([[0, 'near the camera only'], [1, 'as a picture'], [4, 'as a model too']])('lies down where a car felled it, drawn at detail %i %s', async detail => {
    const scene = new Scene(new NullEngine()); scenes.push(scene); const own = FOREST_SPECIES.indexOf('trembling-aspen') + .3, list = Float32Array.from([0, 0, 12, 8, own, 4, 0, 14, 8, own]), forest = new Forest(scene, new TransformNode('root', scene), async () => bytes), eye = new Vector3(0, 3, 0), look = () => forest.update(eye, { x: 0, y: 0, z: 0 }, eye, false, 0, .3, { x: .3, y: .8, z: .2 });
    forest.setDetail(detail); forest.addTile('t', list, ground, solidLand(list)); await new Promise(done => setTimeout(done, 5)); for (let n = 0; n < 30; n++) look();
    const tops = () => scene.meshes.filter(m => m.isEnabled() && /^forest-(tile|close)/.test(m.name)).flatMap(m => { const size = m.getVerticesData('treeSize')!, out: number[][] = []; for (let c = 0; c < size.length; c += 16) if (size[c]) { const code = size[c + 1]!, n = -code; out.push(code > 0 ? [0, 0, code] : [Math.floor(n / LEAN.high / LEAN.turn) / LEAN.tilt * LEAN.most, Math.floor(n / LEAN.high) % LEAN.turn / LEAN.turn, n % LEAN.high / LEAN.perMetre]); } return out; });
    const models = () => scene.meshes.filter(m => m.name.startsWith('forest-near-') && m.isEnabled()).flatMap(m => (m as Mesh).thinInstanceGetWorldMatrices().map(w => w.m[5]!)).sort((a, b) => a - b);
    expect(tops().map(t => t[0])).toEqual([0, 0]); expect(models().length).toBe(detail === 4 ? 2 : 0);
    const fall = { dx: 1, dz: 0, seconds: 1, angle: Math.PI / 2 }; landFalls.set(list, new Map([[1, fall]])); changedTrees(); for (let n = 0; n < 3; n++) look();
    // One lies toward x (a quarter turn) at its full length, the other stands; a model turns about its foot.
    const now = tops().sort((a, b) => a[0]! - b[0]!); expect(now[0]![0]).toBe(0); expect(now[1]![0]).toBeCloseTo(Math.PI / 2, 1); expect(now[1]![1]).toBe(.25); expect(now[1]![2]).toBeCloseTo(now[0]![2]!, 1);
    if (detail === 4) { expect(models()[0]).toBeCloseTo(0, 4); expect(models()[1]).toBeGreaterThan(.3); }
    if (detail > 0) {
      const pos = forest.shadowMesh.getVerticesData('position')!;
      expect(pos.length).toBe(24);
      const spans = [0, 12].map(i => (pos[i+6]! + pos[i+9]! - pos[i]! - pos[i+3]!) / 2);
      expect(Math.max(...spans)).toBeGreaterThan(3);
    }
    landFalls.clear(); changedTrees(); forest.dispose();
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

it.each([0,1,2,3,4,5])('keeps the same solid trunk through the approach on detail %i',async detail=>{
  const scene=new Scene(new NullEngine()); scenes.push(scene);
  const forest=new Forest(scene,new TransformNode('root',scene),async()=>bytes);
  const list=Float32Array.from([8,0,0,14,FOREST_SPECIES.indexOf('trembling-aspen')+.32]);
  const land=solidLand(list),eye=new Vector3(0,3,-130);
  forest.setDetail(detail);forest.addTile('approach',list,ground,land);
  await new Promise(done=>setTimeout(done,5));
  let size=0;
  for(;eye.z<=5;eye.z++){
    forest.update(eye,Vector3.Zero(),eye,false,0,0,{x:.2,y:.7,z:.5});
    if(eye.z< -45)continue;
    const heights=scene.meshes.filter(m=>m.isEnabled()&&/^forest-(tile|close)/.test(m.name)).flatMap(m=>{
      const data=m.getVerticesData('treeSize')!,result:number[]=[];
      for(let k=0;k<data.length;k+=16)if(data[k])result.push(data[k+1]!);
      return result;
    });
    expect(heights).toHaveLength(1);
    size ||= heights[0]!;expect(size).toBeGreaterThan(3);expect(heights[0]).toBeCloseTo(size,4);
    expect([...list.slice(0,3)]).toEqual([8,0,0]);
  }
  forest.dispose();
});

import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
it('submits only visible near models and restores the complete stand for mirrors',async()=>{
 const scene=new Scene(new NullEngine());scenes.push(scene);
 const eye=new Vector3(0,3,200),camera=new FreeCamera('drive',eye,scene);
 const forest=new Forest(scene,new TransformNode('root',scene),async()=>bytes);
 forest.setDetail(5);forest.addTile('turn',woods(),ground);
 await new Promise(done=>setTimeout(done,5));
 const draw=(single:boolean)=>{
  forest.singleView=single;
  forest.update(eye,Vector3.Zero(),eye,false,0,.3,{x:.3,y:.8,z:.2});
  scene.onBeforeRenderObservable.notifyObservers(scene);
  return scene.meshes.reduce((n,m)=>n+(m.name.startsWith('forest-near-')&&m.isEnabled()&&m.isVisible?(m as Mesh).thinInstanceCount:0),0);
 };
 for(let i=0;i<60;i++)draw(false);
 const all=draw(false);
 expect(all).toBeGreaterThan(10);
 for(const z of [300,100,300]){
  camera.setTarget(new Vector3(0,3,z));
  const seen=draw(true);
  expect(seen).toBeGreaterThan(0);expect(seen).toBeLessThan(all);
  expect(draw(false)).toBe(all);
 }
 forest.dispose();
});

it('warms the instanced shader even on an empty opening tile',async()=>{
 const scene=new Scene(new NullEngine());scenes.push(scene);
 const forest=new Forest(scene,new TransformNode('root',scene),async()=>bytes);
 forest.setDetail(0);expect(forest.nearReady).toBeUndefined();
 forest.setDetail(3);await forest.nearReady;
 const release=forest.rehearseNear();
 const mesh=scene.meshes.find(m=>m.name.startsWith('forest-near-')) as Mesh;
 expect(mesh.isEnabled()).toBe(true);expect(mesh.thinInstanceCount).toBe(1);
 release!();expect(mesh.isEnabled()).toBe(false);
 forest.dispose();
});

it('warms both forest index widths even when the opening is treeless',()=>{
 const scene=new Scene(new NullEngine());scenes.push(scene);
 const forest=new Forest(scene,new TransformNode('root',scene));
 const mesh=forest.rehearseCard(false);
 expect(mesh.material).toBe(forest.farMaterial);
 expect(mesh.alwaysSelectAsActiveMesh).toBe(true);
 expect(mesh.getTotalIndices()).toBe(6);
 expect(mesh.getVerticesData('treeSize')).toEqual(new Float32Array(16));
 const wide=forest.rehearseCard(true);
 expect(mesh.getIndices()).toBeInstanceOf(Uint16Array);
 expect(wide.getIndices()).toBeInstanceOf(Uint32Array);
 wide.dispose();
 mesh.dispose();
 forest.dispose();
});

it('draws the occupied close-tree buffer prefix rather than all reserved slots',async()=>{
 const {CloseTrees}=await import('../src/render/look/close-trees');
 const {StandardMaterial}=await import('@babylonjs/core/Materials/standardMaterial');
 const scene=new Scene(new NullEngine());scenes.push(scene);
 const trees=new CloseTrees(scene,new TransformNode('close-root',scene),new StandardMaterial('tree',scene));
 const own=FOREST_SPECIES.indexOf('trembling-aspen')+.25;
 const list=Float32Array.from([0,0,0,12,own,0,0,30,12,own,0,0,70,12,own]);
 trees.addTile('t',{forest:list,solid:solidLand(list),ground,drawn:()=>0});
 const check=(z:number,count:number,slots:number)=>{
  trees.update(0,z,0,'summer');
  expect(trees.count).toBe(count);
  const mesh=scene.meshes.find(c=>c.name==='forest-close')!;
  expect(mesh.subMeshes[0]!.indexCount).toBe(slots*6);
  const data=mesh.getVerticesData('treeSize')!;
  expect(Array.from({length:slots},(_,i)=>data[i*16]).filter(Boolean)).toHaveLength(count);
 };
 check(0,3,3);
 check(-30,2,2);
 check(75,3,3);
 check(100,2,3); // First slot is now empty but the last occupied slot must still render.
 check(300,0,0);
 trees.dispose();
});
