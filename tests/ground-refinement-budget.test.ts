import {it,expect} from 'vitest';
import {refine} from '../src/world/refine-ground';
it('charges one face for a boundary edge and two for a shared edge',()=>{
 const bed={mesh:{positions:Float32Array.of(0,0,0,4,0,0,0,0,4,4,0,4),indices:Uint32Array.of(0,2,1,1,2,3)},anchor:{x:0,y:0,z:0}};
 const counts:number[]=[];
 refine(bed,1,(_x,_z,_len,_slope,_ax,_az,_bx,_bz,count)=>{counts.push(count);return .5;},20,true);
 expect(counts.sort()).toEqual([1,1,1,1,2]);
 expect(bed.mesh.indices.length/3).toBe(8);
 expect(counts.reduce((a,b)=>a+b,0)).toBe(bed.mesh.indices.length/3-2);
});
it('charges actual newly-created triangle counts through successive passes',()=>{
 const bed={mesh:{positions:Float32Array.of(0,0,0,8,0,0,0,0,8,8,0,8),indices:Uint32Array.of(0,2,1,1,2,3)},anchor:{x:0,y:0,z:0}};
 const counts:number[]=[];
 refine(bed,2,(_x,_z,_len,_slope,_ax,_az,_bx,_bz,count)=>{counts.push(count);return .5;},30,true);
 expect(bed.mesh.indices.length/3).toBe(32);
 expect(counts.reduce((a,b)=>a+b,0)).toBe(30);
 expect(counts.filter(c=>c===1)).toHaveLength(12);
 expect(counts.filter(c=>c===2)).toHaveLength(9);
});
it('can spend the final one-triangle allowance on a boundary split',()=>{
 const bed={mesh:{positions:Float32Array.of(0,0,0,4,0,0,0,0,4),indices:Uint32Array.of(0,2,1)},anchor:{x:0,y:0,z:0}};
 let budget=1;
 refine(bed,1,(x,z,_len,_slope,_ax,_az,_bx,_bz,count)=>{
   // Only the diagonal between nonzero vertex IDs is eligible.
   if(x!==2||z!==2||count>budget)return 0;
   budget-=count;return .5;
 },5,true);
 expect(budget).toBe(0);
 expect(bed.mesh.indices.length/3).toBe(2);
});
