import {it,expect} from 'vitest';
import {compressPart,expandPart} from '../src/app/tile-workshop-codec';
it.each([-1,1])('round trips both hemispheres %d',z=>{
 const p={key:'t',positions:Array.from({length:120},(_,i)=>i),normals:Array.from({length:120},(_,i)=>i%3===2?z:0),indices:[],uvs:[],colors:[]};
 compressPart(p);expect(p.positions).toHaveLength(0);
 expandPart(p);expect(p.positions[71]).toBeCloseTo(71,2);expect(p.normals[2]).toBe(z);
});
