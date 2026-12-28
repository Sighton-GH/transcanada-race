import {it,expect} from 'vitest';
import {supportFor,bridgeHollows,needsBarrier} from '../src/world/link-support';
it('distinguishes room for slopes',()=>expect([2,5,8].map(d=>supportFor(3,d))).toEqual(['wall','riprap','grass']));
it('keeps landings on either side',()=>{
 const rows=[0,5,10,15].map(u=>({u,bridge:false,beside:false,hideAll:false,y:9}));
 bridgeHollows(rows,[9,0,0,9]);
 expect(rows.map(r=>r.bridge)).toEqual([false,true,true,false]);
});
it('builds no deck where something else lies beside the hollow',()=>{
 const rows=[0,5,10,15,20,25,30,35].map(u=>({u,bridge:false,beside:false,hideAll:false,y:9}));
 // The first hollow is the highway's own bank at one end.
 bridgeHollows(rows,[9,0,0,9,9,0,0,9],row=>row.u<=5);
 expect(rows.map(r=>r.bridge)).toEqual([false,false,false,false,false,true,true,false]);
});
it('reserves lane clearance for bank barriers',()=>{
 expect(needsBarrier(3,4,.6,1)).toBe(true);
 expect(needsBarrier(3,4,.1,1)).toBe(false);
});
