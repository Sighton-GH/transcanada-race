import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
// @ts-expect-error Offline compiler.
import { compile,output } from '../scripts/highway-walls.mjs';
import { walls } from '../src/world/generated/highway-walls';
import { buildWalls } from '../src/world/highway-walls';
import { MeshBuilder } from '../src/world/interchanges';
import { raceWorld } from './support/ground-tiles';

it('projects Highway 1 retaining records and omits walls on flat ground',async()=>{
  expect(readFileSync(output,'utf8')).toBe(compile());
  let built=0;
  for(const {world:{route}} of (await raceWorld()).sections){
    for(const w of walls[route.id]??[]){
      const anchor=route.sample(w.from), mesh=new MeshBuilder(anchor);
      buildWalls(route,w.from,w.from+2,mesh,()=>anchor.y);
      expect(mesh.indices.length).toBe(0);
      buildWalls(route,w.from,w.from+2,mesh,()=>anchor.y+(w.above?6:-6));
      if(mesh.indices.length)built++;
    }
  }
  expect(built).toBeGreaterThan(10);
},30000);
