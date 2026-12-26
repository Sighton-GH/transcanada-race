import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {CarKit} from '../src/render/car-kit';
import {helmetShell} from '../src/render/race-helmet';

it.each([0,1,2] as const)('closes the visor opening with exactly one outward skin at grade %i',grade=>{
 const engine=new NullEngine(),scene=new Scene(engine),kit=new CarKit(scene,new TransformNode('head',scene),0,grade);
 const shell=kit.material('shell','#222222'),visor=kit.material('visor','#eeaa33');
 helmetShell(kit,0,0,0,shell,visor,shell,shell);
 const edges=new Map<string,number>();
 expect(kit.meshes.some(m=>m.material===visor)).toBe(true);
 for(const mesh of kit.meshes){
  const world=mesh.computeWorldMatrix(true);
  const p=mesh.getVerticesData('position')!,order=mesh.getIndices()!;
  const key=(i:number)=>Vector3.TransformCoordinates(Vector3.FromArray(p,order[i]!*3),world).asArray().map(v=>Math.round(v*1e6)).join(',');
  for(let i=0;i<order.length;i+=3)for(let j=0;j<3;j++){
   const a=key(i+j),b=key(i+(j+1)%3),edge=a+'/'+b;
   edges.set(edge,(edges.get(edge)??0)+1);
  }
 }
 const bad=[...edges].filter(([edge,n])=>n!==1||!edges.has(edge.split('/').reverse().join('/')));
 expect(bad.slice(0,5)).toEqual([]);
 engine.dispose();
});
