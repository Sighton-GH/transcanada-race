import {expect,it} from 'vitest';
import {clearOfCars,People,addWalks} from '../src/render/people';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import type {WorldRoute} from '../src/world/route';
const car={x:0,y:0,z:0,heading:0,speedMps:50,halfLengthM:2.5,halfWidthM:1};
it('clears ahead of fast and reversing cars and around sliding cars',()=>{
 expect(clearOfCars(1,34,[car])).toBe(false);
 expect(clearOfCars(0,-24,[{...car,speedMps:-32}])).toBe(false);
 expect(clearOfCars(9,0,[car])).toBe(false);
 expect(clearOfCars(30,5,[car])).toBe(true);
});
it('removes the draw on approach, beyond 250 m and on tile release',()=>{
 const engine=new NullEngine(),scene=new Scene(engine);
 try{
  const people=new People(scene,{id:'empty'} as WorldRoute),o={x:0,y:0,z:0};
  const drop=addWalks(scene,Float32Array.of(1,0,0,1,0,10),o);
  const view={camera:o,origin:o,plan:undefined,sunHeight:1,timeS:1,progressM:0,reducedMotion:false,dt:.01,cars:[]};
  const mesh=scene.getMeshByName('walkers')!;
  people.update(view,1,0,false);expect(mesh.isEnabled()).toBe(true);
  people.update({...view,cars:[car]},1,0,false);expect(mesh.isEnabled()).toBe(false);
  people.update({...view,camera:{...o,x:300}},1,0,false);expect(mesh.isEnabled()).toBe(false);
  drop();people.update(view,1,0,false);expect(mesh.isEnabled()).toBe(false);
 }finally{scene.dispose();engine.dispose();}
});
