import {it,expect} from 'vitest';
import {brokenReturns,clearReturns,widenSpans} from '../src/world/bridge-return';
const span=()=>[false,false,true,true,false,false].map((bridge,i)=>({bridge,u:5*i}));
it('finds a gap touching the deck',()=>expect(brokenReturns(span(),[false,true,false,true,true,true])).toEqual([2]));
it('extends only one row',()=>{const r=span();widenSpans(r);expect(r.map(q=>q.bridge)).toEqual([false,true,true,true,true,false]);});
it('moves beyond obstructed footing',()=>{
 const rows=span().map(r=>({...r,hideAll:false,beside:false}));
 clearReturns(rows,i=>i===1);
 expect(rows.map(r=>r.bridge)).toEqual([true,true,true,true,false,false]);
});
