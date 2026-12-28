import {it,expect} from 'vitest';
import {supportFor,bridgeHollows} from '../src/world/link-support';
it('distinguishes room for slopes',()=>expect([2,5,7].map(d=>supportFor(3,d,'a'))).toEqual(['wall','riprap','grass']));
it('keeps landings on either side',()=>{
 const rows=[0,5,10,15].map(u=>({u,bridge:false,beside:false,hideAll:false,y:9}));
 bridgeHollows(rows,[9,0,0,9],'a');
 expect(rows.map(r=>r.bridge)).toEqual([false,true,true,false]);
});
import {needsBarrier} from '../src/world/link-support';
it('reserves lane clearance for bank barriers',()=>{
 expect(needsBarrier(3,4,.6,1)).toBe(true);
 expect(needsBarrier(3,4,.1,1)).toBe(false);
});
