import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { fillTree, Forest } from '../src/render/look/forest';
import { FOREST_SPECIES } from '../src/world/forest-mix';
import { plantedReach } from '../src/render/vegetation-selection';

it('does not cast shadows for planted trees wholly outside the card fade reach', () => {
 const engine=new NullEngine(),scene=new Scene(engine),forest=new Forest(scene,new TransformNode('root',scene),async()=>new ArrayBuffer(0));
 try{
  const ground={lon:-120,lat:51,seaOffsetM:100},species=FOREST_SPECIES.indexOf('paper-birch')+.13;
  const trees=[10,400].map(z=>fillTree(Float32Array.of(0,0,z,21,species),0,ground));
  const eye=new Vector3(0,3,0),sun=new Vector3(.2,.7,.3),look=()=>forest.update(eye,Vector3.Zero(),eye,false,0,.3,sun);
  forest.setDetail(5);forest.setPlanted(trees,plantedReach(400));
  look();
  expect(forest.state.plantedReachM).toBeLessThan(400);
  expect(forest.shadowMesh.subMeshes[0]!.indexCount).toBe(6);
  // If the complete tree population fits, there is no planted fade and both cast.
  forest.setPlanted(trees);look();
  expect(forest.state.plantedReachM).toBe(0);
  expect(forest.shadowMesh.subMeshes[0]!.indexCount).toBe(12);
 }finally{forest.dispose();scene.dispose();engine.dispose();}
});
