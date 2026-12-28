import {expect,it} from 'vitest';
import {LAND} from '../src/world/land-classes';
import type {LandUse} from '../src/world/land-use';
import {outline} from '../src/world/water-outline';

/** One sheet of water from its banks; each is a line of its own, run in the direction it was mapped. */
const sheet=(...banks:(readonly (readonly [number,number])[])[])=>{
  const edges=banks.flatMap(bank=>bank.slice(1).flatMap((b,k)=>[...bank[k]!,...b])),xs=edges.filter((_,k)=>k%2===0),zs=edges.filter((_,k)=>k%2===1);
  return outline({cells:[{areas:[{kind:LAND.water,edges:Float64Array.from(edges),x0:Math.min(...xs),x1:Math.max(...xs),z0:Math.min(...zs),z1:Math.max(...zs)}],brooks:[]}]} as unknown as LandUse);
};
const FAR=60_000;
const at=(x:number,z:number)=>[FAR+x,FAR+z] as const;

it('knows a wide river by its banks, whichever way each of them was mapped',()=>{
  const left=[at(0,0),at(0,900)],right=[at(80,0),at(80,900)],ends=[[at(0,0),at(80,0)],[at(0,900),at(80,900)]];
  for(const banks of [[left,right],[left,[...right].reverse()],[[...left].reverse(),right]])
    expect(sheet(...banks,...ends).river(...at(40,450))).toBe(true);
});
it('does not take a creek mapped by its banks for a river, whichever way they run and however far from the origin',()=>{
  const left=[at(0,0),at(0,900)],right=[at(8,0),at(8,900)],ends=[[at(0,0),at(8,0)],[at(0,900),at(8,900)]];
  for(const banks of [[left,right],[left,[...right].reverse()]]){
    const map=sheet(...banks,...ends);
    expect(map.hit(...at(4,450))).toBe(true);expect(map.river(...at(4,450))).toBe(false);
  }
});
