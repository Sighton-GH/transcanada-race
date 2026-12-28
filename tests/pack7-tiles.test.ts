import {it,expect} from 'vitest';
import {compressPart,expandPart} from '../src/app/tile-workshop-codec';
it.each([-1,1])('round trips both hemispheres %d',z=>{
 const p={key:'t',positions:Array.from({length:120},(_,i)=>i),normals:Array.from({length:120},(_,i)=>i%3===2?z:0),indices:[],uvs:[],colors:[]};
 compressPart(p);expect(p.positions).toHaveLength(0);
 expandPart(p);expect(p.positions[71]).toBeCloseTo(71,2);expect(p.normals[2]).toBe(z);
});
import {SharedTopology} from '../src/app/tile-workshop-share';
it('shares exact neighbour indices and checks unsampled entries',()=>{
 const table=new SharedTopology();
 const part=()=>({key:'t',positions:[],normals:[],uvs:[],colors:[],indices:Uint16Array.from({length:120},(_,i)=>i)});
 const a=part(),b=part(),c=part();c.indices[1]=8;
 table.share(a);table.share(b);table.share(c);
 expect(a.indices).toBe(b.indices);expect(c.indices).not.toBe(a.indices);
});
it('keeps open edges identical under different quantization ranges',()=>{
 function decoded(extent:number){
   const p={key:'rim',positions:Array.from({length:120},(_,i)=>i===0?.123456:i===3?extent:i/100),
     normals:Array.from({length:120},(_,i)=>i%3===1?1:0),indices:[0,1,2,2,1,3],uvs:[],colors:[]};
   compressPart(p);
   expect(p.positions).toHaveLength(0);
   expandPart(p);
   return p.positions[0];
 }
 expect(decoded(100)).toBe(Math.fround(.123456));
 expect(decoded(100)).toBe(decoded(275));
});
