import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
// @ts-expect-error Offline compiler.
import { compile, output } from '../scripts/river-structures.mjs';
import { rivers } from '../src/world/generated/river-structures';
import { buildStructureTile } from '../src/world/highway-structures';
import { raceWorld } from './support/ground-tiles';

it('matches both banks and clears the pavement at the audited highway spans',async()=>{
  expect(readFileSync(output,'utf8')).toBe(compile());
  const shortSpans = new Map([['OSM 298365612',19],['OSM 269994549/269994556',26],['OSM 270272512',25]]);
  let count=0;const sources=new Set<string>();
  for(const {world:{route}} of (await raceWorld()).sections) for(const d of rivers[route.id]??[]){
    count++;expect(sources.has(d.source)).toBe(false);sources.add(d.source);
    // Retain the 30 m floor for all original spans. Three additional OSM
    // crossings are shorter, so check their specific projected extents.
    if(shortSpans.has(d.source)) {
      expect(d.to-d.from).toBe(shortSpans.get(d.source));
      shortSpans.delete(d.source);
    } else expect(d.to-d.from).toBeGreaterThan(30);
    const anchor=route.sample(d.from);
    const p=buildStructureTile({route,anchor,interval:[d.from,d.to]}).steel.positions;
    expect(p.length).toBeGreaterThan(0);
    if(d.name==='R.W. BRUHN') {
      expect(d.kind).toBe('girder');
      expect(d.source).toBe('OSM 30574904');
      for(let i=0;i<p.length;i+=3) {
        const q=route.project(anchor.x+p[i]!,anchor.z+p[i+2]!,d.from,d.to-d.from+30);
        expect(anchor.y+p[i+1]!-q.sample.y).toBeLessThan(-1);
      }
    }
    if(d.kind==='through') for(let i=0;i<p.length;i+=3){
      const q=route.project(anchor.x+p[i]!,anchor.z+p[i+2]!,d.from,d.to-d.from+30);
      const h=anchor.y+p[i+1]!-q.sample.y;
      if(h>=-.5 && h<5) expect(Math.abs(q.lateral)).toBeGreaterThan(q.sample.width/2);
    }
  }
  expect(shortSpans.size).toBe(0);
  expect(count).toBe(20);
  expect(sources.has('OSM 1028559017/1028559015')).toBe(true);
},30000);
