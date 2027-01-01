import { expect,it } from 'vitest';
import { railDeckInfluences } from '../src/world/land-rails';

it('finds exact old nearest-deck influence while scanning long track in linear work',()=>{
  const run=Array.from({length:2000},(_,i)=>({s:i*6+(i%4)*.125}));
  const decks=run.map((_,i)=>i%137===0||i%137===20?{y:10,dx:0,dz:0}:undefined);
  // Old renderer examined every deck entry for each track sample.
  const reference=run.map((p,k)=>{let best=0,from=-1;decks.forEach((d,j)=>{if(!d)return;const v=1-Math.abs(run[j]!.s-p.s)/60;if(v>best){best=v;from=j;}});return {best,from,k};});
  let reads=0;
  const observed=new Proxy(decks,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))reads++;return Reflect.get(target,key,receiver);}});
  expect(railDeckInfluences(run,observed)).toEqual(reference);
  expect(reads).toBe(run.length);
  const ties=[{s:0},{s:30},{s:60},{s:120}];
  const a={y:10,dx:0,dz:0};
  expect(railDeckInfluences(ties,[a,undefined,a,undefined])).toEqual([{best:1,from:0,k:0},{best:.5,from:0,k:1},{best:1,from:2,k:2},{best:0,from:-1,k:3}]);
});
