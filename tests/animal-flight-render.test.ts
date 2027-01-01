import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {LandAnimals} from '../src/render/land-animals';
import {LandThingsMaterial} from '../src/render/land-things';
import {ANIMALS} from '../src/world/wildlife';

for(const end of [0,13])it('does not collapse or run in place when the grounded flight path stops at '+end+'m',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene),material=new LandThingsMaterial(scene),animals=new LandAnimals(material,root);
 try{
  animals.add(Float32Array.of(ANIMALS.indexOf('deer'),.5,0,0,0,end,0,0,end,0,0,end,0,0,end,0,0),{x:0,y:0,z:0});
  animals.update(10,{x:-40,z:0});animals.update(10.1,{x:-20,z:0});
  for(let i=2;i<=35;i++)animals.update(10+i/10,{x:-20,z:0});
  const active=scene.meshes.filter(m=>m.name.startsWith('animal-deer-')&&m.isEnabled()) as Mesh[];
  expect(active).toHaveLength(1);
  const mesh=active[0]!,m=mesh.thinInstanceGetWorldMatrices()[0]!;
  expect(m.determinant()).toBeGreaterThan(.7);
  expect(mesh.name).toBe('animal-deer-stand');
  expect(m.m[12]!+mesh.position.x).toBeCloseTo(end,3);
  expect(m.m[14]!+mesh.position.z).toBeCloseTo(0,3);
 }finally{animals.dispose();material.dispose();scene.dispose();engine.dispose();}
});
