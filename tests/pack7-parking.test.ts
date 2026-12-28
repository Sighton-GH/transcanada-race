import {it,expect} from 'vitest';
import {parkedModel,parkVehicle} from '../src/world/parking-shapes';
import {ThingBuilder} from '../src/world/land-things';
it('includes everyday traffic',()=>expect(Array.from({length:100},(_,i)=>parkedModel(i/100).id)).toEqual(expect.arrayContaining(['sedan','pickup','panel-van'])));
it('registers oriented collision',()=>{
 const b=new ThingBuilder();b.begin(1,2,true,true);
 parkVehicle(b,1,0,2,1,[54,55,56],.2,.5,true);
 expect(b.standing[7]).toBe(1);
});
import {parkedBody} from '../src/world/parked-body';
it('keeps dynamic ranges separate within one draw',()=>{
 const b=new ThingBuilder();
 for(const x of [1,10]){
  const finish=b.parked('sedan');
  parkVehicle(b,x,0,0,0,[40,50,60],0,.5,true);finish();
 }
 const [p]=b.finish(),[a,c]=p.parked!,base=p.positions.slice();
 const move=parkedBody(p,a,1,0,0);
 move(5,0,0,.5);
 expect(c.firstSolid).toBe(1);
 expect(p.positions.slice(c.start)).toEqual(base.slice(c.start));
 move(0,0,0,0);expect(p.positions).toEqual(base);
});
