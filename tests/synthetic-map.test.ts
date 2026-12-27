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

import {inspectLink} from '../scripts/audit-links';
for(const seed of [31,73,151])it('audits clean and broken approaches on generated leg '+seed,()=>{
  const deck=10+seed%9;
  const leg=['road','ramp','road'].map((kind,k)=>({
    kind,rows:Array.from({length:48},(_,i)=>({
      u:5*i,y:(seed%5+k)*.03*i,bridge:i>=deck&&i<=deck+6,
    })),
    wings:{[-1]:Array<boolean>(48).fill(true),1:Array<boolean>(48).fill(true)},
  }));
  function inspect(){
    const faults:string[]=[];
    for(const {kind,rows,wings} of leg)inspectLink(kind,rows,wings,(_,fault)=>faults.push(fault));
    return faults;
  }
  expect(inspect()).toEqual([]);
  leg[0].wings[-1][deck]=false;
  leg[1].rows[4].y+=2;
  leg[2].rows[36].bridge=true;
  expect(inspect()).toEqual(expect.arrayContaining(['missing wing -1','grade','isolated deck','launch 100 forward']));
});
import {facadeTriangles} from '../scripts/map-mesh';
it('inspects overlapping visible roof wings even with identical cladding',()=>{
 const mesh={key:'wing',detail:false,positions:Float32Array.of(0,4,0,0,4,4,4,4,0),
   normals:new Int8Array(12),coords:new Float32Array(12),codes:new Uint8Array(12),
   tints:new Uint8Array(12),indices:Uint32Array.of(0,1,2,0,1,2)};
 const hits=fightingFaces(facadeTriangles({facades:[mesh]}),{nearM:.002,leastM2:.1,cellM:6});
 expect(hits.map(h=>h.areaM2)).toEqual([8]);
});
