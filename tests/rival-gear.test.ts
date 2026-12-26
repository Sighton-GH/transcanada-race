import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {createRivals} from '../src/ai/rivals';
import {getVehicleDefinition} from '../src/vehicles';
import {createActorVisual} from '../src/render/actor-visual';

it('keeps fifteen distinct helmet layouts on identical cars, independent of paint and build order',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),def=getVehicleDefinition('atlas-v16');
 const rivals=createRivals([def.id]);
 for(const level of [0,5]){
  const layout=(id:string)=>{
   const actor=createActorVisual(scene,def,level,0,id);
   // Only the column chooses the finish. The row belongs to this instance.
   const uv=actor.meshes[0]!.getVerticesData('uv')!;
   const result=Array.from(uv).filter((_,i)=>i%2===0).join(',');
   actor.dispose();return result;
  };
  const plain=layout(''),first=rivals.map(r=>layout(r.id));
  expect(new Set([plain,...first]).size).toBe(16);
  expect(layout(rivals[0]!.id)).toEqual(first[0]);
 }
 engine.dispose();
});
