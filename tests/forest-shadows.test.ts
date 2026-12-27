import { expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { Forest, FOREST_LEVELS, fillTree } from '../src/render/look/forest';
import { FOREST_SPECIES } from '../src/world/forest-mix';

it('keeps shadow buffers across moving selections and draws just the active silhouettes (G15, G16)', () => {
  const engine = new NullEngine(), scene = new Scene(engine);
  const forest = new Forest(scene, new TransformNode('root', scene), async () => new ArrayBuffer(0));
  const ground = { lon: -122, lat: 49, seaOffsetM: 88 };
  const trees = Array.from({ length: 1000 }, (_, i) => fillTree(
    Float32Array.of((i % 10) - 5, 0, 10 + i / 20, 18, FOREST_SPECIES.indexOf('paper-birch') + .32), 0, ground,
  ));
  const mesh = forest.shadowMesh, eye = Vector3.Zero();
  const frame = (n: number, x: number) => {
    forest.setPlanted(trees.slice(0, n));
    forest.update(eye, Vector3.Zero(), eye, false, 0, .3, new Vector3(x, .7, .3));
    return mesh.subMeshes[0]!.indexCount / 6;
  };
  try {
    forest.setDetail(5);
    expect(frame(1000, 0)).toBe(1000);
    const indices = mesh.geometry!.getIndexBuffer(), submesh = mesh.subMeshes[0]!;
    const positions = mesh.getVertexBuffer('position')!.getBuffer(), uv = mesh.getVertexBuffer('uv')!.getBuffer();
    const initial = mesh.getVerticesData('position')![0], summer = Array.from(mesh.getVerticesData('uv')!.slice(0, 8));
    const allocations = vi.spyOn(mesh, 'setVerticesData');
    for (const n of [890, 400, 1, 912, 999]) {
      expect(frame(n, .65)).toBe(n);
      expect(mesh.geometry!.getIndexBuffer()).toBe(indices);
      expect(mesh.getVertexBuffer('position')!.getBuffer()).toBe(positions);
      expect(mesh.getVertexBuffer('uv')!.getBuffer()).toBe(uv);
      expect(mesh.subMeshes[0]).toBe(submesh);
    }
    expect(mesh.getVerticesData('position')![0]).not.toBe(initial);
    forest.setLook('winter', ground.lon, ground.lat);
    expect(frame(980, 0)).toBe(980);
    expect(Array.from(mesh.getVerticesData('uv')!.slice(0, 8))).not.toEqual(summer);
    expect(allocations).not.toHaveBeenCalled();
    forest.setDetail(2);
    expect(frame(1000, 0)).toBe(FOREST_LEVELS[2]!.shadows);
    expect(mesh.getTotalIndices()).toBe(FOREST_LEVELS[2]!.shadows * 6);
    forest.setDetail(0);
    forest.update(eye, Vector3.Zero(), eye, false, 0, .3, Vector3.Up());
    expect(mesh.isEnabled()).toBe(false);
  } finally {
    vi.restoreAllMocks(); forest.dispose(); scene.dispose(); engine.dispose();
  }
});

it('bounds live and pending tree sheets during rapid detail changes',()=>{
 const engine=new NullEngine(),scene=new Scene(engine);
 const forest=new Forest(scene,new TransformNode('root',scene),async()=>new ArrayBuffer(0));
 try{
  for(let i=0;i<30;i++){
   forest.setDetail(i%2?2:5);
   expect(forest['sheets'].size).toBeLessThanOrEqual(9);
   expect(forest['pendingSheets'].size).toBeLessThanOrEqual(4);
  }
  forest.dispose();
  expect(forest['sheets'].size+forest['pendingSheets'].size).toBe(0);
 }finally{scene.dispose();engine.dispose();}
});
