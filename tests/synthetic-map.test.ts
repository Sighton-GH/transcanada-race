import {expect,it} from 'vitest';
import {profileFaults} from '../src/world/link-profile';
import {brokenReturns} from '../src/world/bridge-return';
for(const seed of [2,17,43])it('checks seeded grade and span '+seed,()=>{
  let state=seed;
  const rows=Array.from({length:60},(_,i)=>{
    state=state*16807%2147483647;
    return {u:i*5,y:Math.sin(i/10)+state/2147483647*.005,bridge:i>=20&&i<=30};
  });
  expect(profileFaults(rows)).toEqual([]);
  expect(brokenReturns(rows,rows.map(()=>true))).toEqual([]);
});
