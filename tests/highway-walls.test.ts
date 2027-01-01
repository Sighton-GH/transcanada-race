import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect,it } from 'vitest';
// @ts-expect-error Offline compiler.
import { compile,output } from '../scripts/highway-walls.mjs';
import { walls } from '../src/world/generated/highway-walls';
import { buildWalls } from '../src/world/highway-walls';
import { MeshBuilder } from '../src/world/interchanges';
import { raceWorld } from './support/ground-tiles';

it('regenerates the Highway 1 retaining records exactly',()=>{
  expect(readFileSync(output,'utf8')).toBe(compile());
},30000);

describe('retaining walls on each actual route',()=>{
  let race:Awaited<ReturnType<typeof raceWorld>>;
  // Cold world-package loading is an independent streaming setup, not
  // a retaining-wall assertion. Keep the existing 30s geometry budget
  // for each section instead of combining seven sections and cold I/O.
  beforeAll(async()=>{race=await raceWorld();},120000);
  for(const id of Object.keys(walls))it(`projects retaining records and omits walls on flat ground: ${id}`,()=>{
    const section=race.sections.find(s=>s.world.route.id===id);expect(section).toBeDefined();
    const route=section!.world.route,records=walls[id]??[];
    let built=0;
    for(const w of records){
      const anchor=route.sample(w.from),mesh=new MeshBuilder(anchor);
      buildWalls(route,w.from,w.from+2,mesh,()=>anchor.y);
      expect(mesh.indices.length,`${id}/${w.id} flat ground`).toBe(0);
      buildWalls(route,w.from,w.from+2,mesh,()=>anchor.y+(w.above?6:-6));
      if(mesh.indices.length)built++;
    }
    // Hope alone retains the original >10 nonvacuity guarantee,
    // without depending on the ordering of independent route tests.
    if(id==='nrn-bc-hope-offline-v1')expect(built).toBeGreaterThan(10);
    console.log({id,records:records.length,built});
  },30000);
});
