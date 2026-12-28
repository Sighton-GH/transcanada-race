import {it,expect} from 'vitest';
import {Footprints,outline} from '../src/world/outline.mjs';
import {pack4} from '../src/trials/pack-4';
import {network} from '../src/world/channel';
import {gradeLots} from '../src/world/lot-grade';
it('rejects cross-cell duplicates without rejecting neighbours',()=>{
 const cell=new Footprints(5);
 const box=(x:number)=>outline([{x,z:0},{x:x+6,z:0},{x:x+6,z:3},{x,z:3}]);
 expect([0,1,6].map(x=>cell.add(box(x)))).toEqual([true,false,true]);
});
it('joins tributaries either side of a rounding boundary',()=>{
 const old=pack4.review;
 try{
  pack4.review='a';
  const a={x:1.99,z:0,height:6},b={x:2.01,z:0,height:7};
  network([[a,{...a,z:20}],[b,{...b,z:20}]]);
  expect(b.height).toBe(6);
 }finally{pack4.review=old;}
});
it('keeps reserved lot vertices pinned',()=>{
 const p=new Float32Array([0,0,0,10,3,0,10,0,10]);
 gradeLots(p,new Uint32Array([0,1,2]),new Uint8Array([1,2,1]),true);
 expect(p[1]+p[7]).toBe(0);
});
import {refine} from '../src/world/refine-ground';
it('propagates every cover pass to the children of a split triangle',()=>{
 const mesh={positions:new Float32Array([0,0,0,4,0,0,0,0,4,4,0,4]),
   indices:new Uint32Array([0,1,2,2,1,3]),groundCover:{rock:[0,1,2],soil:[0,1,2,2,1,3]}};
 const bed={mesh,anchor:{x:0,y:0,z:0},uvs:[0,0,1,0,0,1,1,1]};
 refine(bed,1,()=>.5);
 expect(mesh.groundCover.rock).toHaveLength(12);
 expect(mesh.groundCover.soil).toEqual([...mesh.indices]);
 expect(bed.uvs.length*3).toEqual(mesh.positions.length*2);
});
