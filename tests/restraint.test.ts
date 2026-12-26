import {expect,it} from 'vitest';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {CarKit} from '../src/render/car-kit';
import {restraint} from '../src/render/restraint';

it.each([false,true])('wraps two closed belts over the yoke and into the seat (road %s)',road=>{
 const engine=new NullEngine(),scene=new Scene(engine),kit=new CarKit(scene,new TransformNode('cab',scene),0,2);
 const cloth=kit.material('webbing','#804010');
 restraint(kit,0,1,road?0:-.075,cloth,cloth,road);
 const belts=kit.meshes.filter(m=>m.name.endsWith('harness'));
 expect(belts).toHaveLength(2);
 for(const mesh of belts){
  const p=mesh.getVerticesData('position')!,order=mesh.getIndices()!,edges=new Set<string>();
  const vertex=(i:number)=>Vector3.FromArray(p,i*3);
  let volume=0;
  for(let i=0;i<order.length;i+=3){
   const [a,b,c]=[0,1,2].map(j=>vertex(order[i+j]!));
   volume+=Vector3.Dot(a,Vector3.Cross(c,b))/6;
   for(let j=0;j<3;j++)edges.add(order[i+j]+'/'+order[i+(j+1)%3]);
  }
  expect(volume).toBeGreaterThan(.0001);
  expect(edges.size).toBe(order.length);
  for(const edge of edges)expect(edges.has(edge.split('/').reverse().join('/'))).toBe(true);
  expect(vertex(p.length/3-1).z).toBeLessThan(road?-.21:-.44);
 }
 engine.dispose();
});
