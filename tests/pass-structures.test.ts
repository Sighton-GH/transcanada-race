import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
// @ts-expect-error Offline compiler.
import { compile, output } from '../scripts/pass-structures.mjs';
import { sheds } from '../src/world/generated/pass-structures';
import { buildStructureTile } from '../src/world/highway-structures';
import { tunnelSpans } from '../src/world/tunnel-lining';
import { raceWorld } from './support/ground-tiles';

it('merges paired OSM galleries and leaves the downhill side open between supports',async()=>{
  expect(readFileSync(output,'utf8')).toBe(compile());
  expect(sheds).toHaveLength(8);
  const route=(await raceWorld()).sections.at(-2)!.world.route;
  expect(tunnelSpans(route)).toEqual([]);
  for(const {from,to,open} of sheds){
    const anchor=route.sample(from);
    const {structure}=buildStructureTile({route,anchor,interval:[from,to]});
    const p=structure.positions;
    expect(p.length).toBeGreaterThan(0);
    let posts=0;
    for(let i=0;i<p.length;i+=3){
      const q=route.project(anchor.x+p[i]!,anchor.z+p[i+2]!,from,to-from+20);
      const h=anchor.y+p[i+1]!-q.sample.y;
      if(h<5){
        expect(Math.abs(q.lateral)).toBeGreaterThan(q.sample.width/2);
        if(open*q.lateral>0)posts++;
      }
    }
    expect(posts).toBeGreaterThan(0);
    expect(posts).toBeLessThan(p.length/12);
  }
},30000);
