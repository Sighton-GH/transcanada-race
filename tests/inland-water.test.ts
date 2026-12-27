import {expect,it} from 'vitest';
import {visitCourses} from '../src/world/water-course';
import {COURSES} from '../src/world/generated/water-courses';
import { SurfaceSampler } from '../src/world/surface-sampler';
import {drawnTiles} from './support/ground-tiles';

it('keeps every compiled channel downhill and every lake level',()=>{
  let count=0,rises=0;
  for(const id of Object.keys(COURSES))visitCourses(id,(kind,a,b)=>{
    if(!(kind?a.height>=b.height:a.height===b.height))rises++;
    count++;
  });
  expect(count).toBeGreaterThan(10000);
  expect(rises).toBe(0);
});

it('streams indexed water together with the bed',async()=>{
  const full=process.env.TCR_ALL_WATER;
  const samples=full?Array.from({length:95},(_,i)=>10*i):[60,399.6,634.9,870];
  let drawn=0,overlaps=0,vertices=0;
  for(const km of samples){
    const {tiles}=await drawnTiles([[km*1000,(km+(full?10:0))*1000]]);
    for(const tile of tiles){
      const s=tile.ground?.inland;
      if(!s)continue;
      const n=s.positions.length/3;
      expect(s.flow.length).toBe(n*2);
      expect(s.positions.every(Number.isFinite)&&s.indices.every(k=>k<n)).toBe(true);
      const sampler=new SurfaceSampler([s],24);
      for(const part of tile.surfaces){
        if(!['road','shoulder','building','rail'].includes(part.kind))continue;
        const p=part.positions;
        for(let i=0;i<p.length;i+=3){
          const level=sampler.sampleHeight(p[i]!,p[i+2]!);
          if(level!==undefined&&level>p[i+1]!+.05)overlaps++;
          vertices++;
        }
      }
      drawn++;
      if(full)console.log('water',tile.interval[0],n);
    }
  }
  console.log('Water tiles',drawn,'infrastructure vertices',vertices,'above',overlaps);
  expect(vertices).toBeGreaterThan(0);
  expect(overlaps).toBe(0);
  expect(drawn).toBeGreaterThan(0);
},process.env.TCR_ALL_WATER?3600000:90000);
