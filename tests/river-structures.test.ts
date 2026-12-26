import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
// @ts-expect-error Offline compiler.
import { compile, output } from '../scripts/river-structures.mjs';
import { rivers } from '../src/world/generated/river-structures';
import { buildStructureTile } from '../src/world/highway-structures';
import { raceWorld } from './support/ground-tiles';

it('matches both banks and clears the pavement at the thirteen audited highway spans',async()=>{
  expect(readFileSync(output,'utf8')).toBe(compile());
  let count=0;
  for(const {world:{route}} of (await raceWorld()).sections) for(const d of rivers[route.id]??[]){
    count++;
    expect(d.to-d.from).toBeGreaterThan(30);
    const anchor=route.sample(d.from);
    const p=buildStructureTile({route,anchor,interval:[d.from,d.to]}).steel.positions;
    expect(p.length).toBeGreaterThan(0);
    if(d.kind==='through') for(let i=0;i<p.length;i+=3){
      const q=route.project(anchor.x+p[i]!,anchor.z+p[i+2]!,d.from,d.to-d.from+30);
      const h=anchor.y+p[i+1]!-q.sample.y;
      if(h>=-.5 && h<5) expect(Math.abs(q.lateral)).toBeGreaterThan(q.sample.width/2);
    }
  }
  expect(count).toBe(13);
},30000);
