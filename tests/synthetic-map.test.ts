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
import {segmentDistance} from '../scripts/map-mesh';
import {fitProfile,launch} from '../src/world/link-profile';
import {duplicates,outline} from '../src/world/outline.mjs';
import {lowChannel} from '../src/world/channel';
import {fightingFaces} from './support/fighting-faces';
for(const seed of [7,29,71])it('keeps seeded crossings, tunnel and channel separated '+seed,()=>{
  const side=Array.from({length:41},(_,i)=>({u:5*i,y:i<3?0:Math.min(1,(i-2)/20)*.5}));
  const hill=side.map(r=>15*Math.sin(.04*r.u+seed));
  const ramp=fitProfile(side,hill,side.map((_,i)=>i<3),'c')!;
  const road=side.map((r,i)=>({...r,y:ramp[i]}));
  expect(profileFaults(road)).toEqual([]);
  for(const reverse of [true,false])expect(launch(road,100,reverse).worst).toBeLessThan(.3);
  const faces=[['tunnel',-7],['ground',0],['overpass',7]] as const;
  expect(fightingFaces(faces.map(([name,y])=>({name,look:name,corners:[[0,y,0],[0,y,8],[8,y,0]]})),{nearM:.002,leastM2:.1,cellM:4})).toEqual([]);
  const block=(x:number)=>outline([{x,z:0},{x:x+6,z:0},{x:x+6,z:5},{x,z:5}]);
  expect(duplicates(block(seed),block(seed+6.1))).toBe(false);
  expect(segmentDistance([0,8,0],[0,0,0],[0,9,0])).toBe(0);
  const river=lowChannel(hill);
  expect(river.every((h,i)=>!i||h<=river[i-1])).toBe(true);
});
