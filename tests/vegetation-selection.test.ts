import {describe,it,expect} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {Matrix,Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import {VegetationSelection,selectVegetationMatrices} from '../src/render/vegetation-selection';

describe('visible roadside vegetation budget',()=>{
 it('retains nearby trees when the original population prefix lies kilometres away',()=>{
  const far=Array.from({length:150},(_,i)=>({x:5000+i,z:0})),near=Array.from({length:200},(_,i)=>({x:i-100,z:10}));
  const population=[...far,...near],selection=new VegetationSelection(population);
  const selected=selection.update({x:0,z:0},150)!;
  expect(selected).toHaveLength(150);expect(selected.every(id=>Math.hypot(population[id]!.x,population[id]!.z)<80)).toBe(true);
  expect(population.slice(0,150).every(p=>Math.hypot(p.x,p.z)>4000)).toBe(true);
 });
 it('keeps a stable identity subset, bounded refresh rate and immediate quality changes',()=>{
  const positions=[{x:0,z:0},{x:100,z:0},{x:200,z:0}],selection=new VegetationSelection(positions);
  expect(selection.update({x:0,z:0},1)).toEqual([0]);
  expect(selection.update({x:24,z:0},1)).toBeNull();
  expect(selection.update({x:24,z:0},2)).toEqual([0,1]);
  expect(selection.update({x:199,z:0},2)).toEqual([1,2]);
  expect(selection.update({x:200,z:0},2)).toBeNull();
  expect(selection.update({x:200,z:0},99)).toEqual([0,1,2]);
  expect(selection.update({x:200,z:0},0)).toEqual([]);expect(selection.count).toBe(0);
  expect(positions).toEqual([{x:0,z:0},{x:100,z:0},{x:200,z:0}]);
 });
 it('chooses the same trees as sorting every tree by distance and then by its place in the list',()=>{
  // Trees on a coarse grid: many stand equally far away, so ties at the last place matter.
  let seed=7;const random=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
  const population=Array.from({length:3000},()=>({x:Math.floor(random()*60)*10,z:Math.floor(random()*12)*10})),selection=new VegetationSelection(population);
  let shown:readonly number[]=[];
  for(const [x,count] of [[0,150],[30,150],[300,1000],[330,999],[600,1800],[600,0],[600,2999],[300,3000],[300,9000]] as const){
   const focus={x,z:50},sorted=population.map((p,index)=>({index,distance:Math.hypot(p.x-x,p.z-50)})).sort((a,b)=>a.distance-b.distance||a.index-b.index);
   shown=selection.update(focus,count)??shown;
   expect(shown).toEqual(sorted.slice(0,count).map(p=>p.index).sort((a,b)=>a-b));
  }
 });
 it('preserves all three card transforms and gives actual Babylon instances correct local bounds',()=>{
  const engine=new NullEngine(),scene=new Scene(engine);
  try{
   const mesh=MeshBuilder.CreatePlane('test-card',{width:2,height:4},scene),matrices:number[]=[];
   for(const x of [5000,30,50])for(let k=0;k<3;k++)matrices.push(...Matrix.Compose(Vector3.One(),Quaternion.FromEulerAngles(0,k*Math.PI/3,0),new Vector3(x,2,10)).asArray());
   const source=new Float32Array(matrices),before=source.slice(),selected=selectVegetationMatrices(source,[1,2],3);
   expect(selected).toEqual(source.slice(48));expect(source).toEqual(before);
   mesh.thinInstanceSetBuffer('matrix',selected,16);mesh.computeWorldMatrix(true);
   expect(mesh.thinInstanceCount).toBe(6);
   expect(mesh.getBoundingInfo().boundingBox.minimum.x).toBeCloseTo(29,5);
   expect(mesh.getBoundingInfo().boundingBox.maximum.x).toBeCloseTo(51,5);
   expect(mesh.alwaysSelectAsActiveMesh).toBe(false);
  }finally{scene.dispose();engine.dispose();}
 });
 it('rejects damaged indices and nonfinite focus instead of uploading corrupt transforms',()=>{
  expect(()=>new VegetationSelection([{x:Infinity,z:0}])).toThrow();
  const selection=new VegetationSelection([{x:0,z:0}]);
  expect(()=>selection.update({x:NaN,z:0},1)).toThrow();expect(()=>selection.update({x:0,z:0},.5)).toThrow();
  expect(()=>selectVegetationMatrices(new Float32Array(48),[0,0],3)).toThrow();
  expect(()=>selectVegetationMatrices(new Float32Array(48),[1],3)).toThrow();
 });
});
