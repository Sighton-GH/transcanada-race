import {it,expect} from 'vitest';
import {parkedModel,parkVehicle} from '../src/world/parking-shapes';
import {ThingBuilder} from '../src/world/land-things';
it('includes everyday traffic',()=>expect(Array.from({length:100},(_,i)=>parkedModel(i/100).id)).toEqual(expect.arrayContaining(['sedan','pickup','panel-van'])));
it('registers oriented collision',()=>{
 const b=new ThingBuilder();b.begin(1,2,true,true);
 parkVehicle(b,1,0,2,1,[54,55,56],.2,.5,true);
 expect(b.standing[7]).toBe(1);
});
