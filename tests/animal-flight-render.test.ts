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
  animals.update(10,{x:-40,z:0});animals.update(10.1,{x:-20,z:0},30);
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

it('skips the resident scan for wholly distant wildlife tiles and draws them when the camera moves',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene),material=new LandThingsMaterial(scene),animals=new LandAnimals(material,root);
 try{
  const spot=(x:number,z:number)=>[ANIMALS.indexOf('deer'),.5,x,0,z,x,0,z,x,0,z,x,0,z,x,0,z];
  animals.add(Float32Array.from(spot(100,0)),{x:0,y:0,z:0});
  animals.add(Float32Array.from(Array.from({length:80},(_,i)=>spot(1000+i%10*5,Math.floor(i/10)*5)).flat()),{x:0,y:0,z:0});
  const tiles=(animals as unknown as {tiles:Set<unknown>}).tiles,raw=[...tiles][1]!;
  const residents=(Array.isArray(raw)?raw:(raw as {herd:unknown[]}).herd) as unknown[];
  let visited=0;
  Object.defineProperty(residents,Symbol.iterator,{value:function*(this:unknown[]){for(let i=0;i<this.length;i++){visited++;yield this[i];}}});
  for(let i=0;i<60;i++)animals.update(10+i/60,{x:0,z:0});
  expect(animals.drawn).toBe(1);
  expect(visited).toBe(0);
  animals.update(12,{x:1020,z:10});
  expect(animals.drawn).toBe(80);
  expect(visited).toBe(80);
 }finally{animals.dispose();material.dispose();scene.dispose();engine.dispose();}
});

for(const sample of [
 {label:'slow car through a long frame',from:-40,to:-34,dt:2,speed:3,run:false},
 {label:'stationary car after relocation',from:-6000,to:-20,dt:.1,speed:0,run:false},
 {label:'fast car in a normal frame',from:-40,to:-37,dt:.1,speed:30,run:true},
 {label:'fast car when render position has not advanced yet',from:-40,to:-40,dt:.1,speed:30,run:true},
])it('responds to actual vehicle speed: '+sample.label,()=>{
 const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene),material=new LandThingsMaterial(scene),animals=new LandAnimals(material,root);
 try{
  animals.add(Float32Array.of(ANIMALS.indexOf('deer'),.5,0,0,0,13,0,0,26,0,0,39,0,0,52,0,0),{x:0,y:0,z:0});
  animals.update(10,{x:sample.from,z:0},0);animals.update(10+sample.dt,{x:sample.to,z:0},sample.speed);
  const active=scene.meshes.filter(m=>m.name.startsWith('animal-deer-')&&m.isEnabled());
  expect(active).toHaveLength(1);
  expect(/-(stride|step)/.test(active[0]!.name)).toBe(sample.run);
 }finally{animals.dispose();material.dispose();scene.dispose();engine.dispose();}
});
