import {it,expect} from 'vitest';
import {solveNetwork} from '../src/world/network-profile';
it.each(['a','b','c'])('keeps junctions and rounds a crest %s',mode=>{
 const p={u:[0,5,10,15,20],y:[0,0,2,0,0],target:[0,0,0,0,0],fixed:[true,false,false,false,true],ramp:true,low:Array(5).fill(-1),high:Array(5).fill(3)};
 solveNetwork([p],mode);
 expect(p.y[2]).toBeLessThan(.6);
 expect([p.y[0],p.y[4]]).toEqual([0,0]);
});
