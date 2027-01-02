import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect,it } from 'vitest';
// @ts-expect-error Offline compiler.
import { compile,output } from '../scripts/highway-walls.mjs';
import { walls } from '../src/world/generated/highway-walls';
import { buildWalls } from '../src/world/highway-walls';
import { highwaySide } from '../src/world/road-links';
import { MeshBuilder } from '../src/world/interchanges';
import { raceWorld } from './support/ground-tiles';

it('regenerates the Highway 1 retaining records exactly',()=>{
  expect(readFileSync(output,'utf8')).toBe(compile());
},30000);

it('emits each exact provincial wall observation only once while keeping its span',()=>{
  const witnesses=[
    ['hwy1-hope-cache-creek-dev-v1','04945',154008,154026],
    ['hwy1-revelstoke-golden-dev-v1','04412',36460,36482],
  ] as const;
  for(const [id,number,from,to] of witnesses){
    expect(walls[id]?.filter(w=>w.id===number&&w.from===from&&w.to===to&&w.side===1&&!w.above)).toHaveLength(1);
  }
});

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
      // Flat relative to each highway carriageway, not the eastbound
      // centreline: the source-backed west road may lie metres lower.
      const flat=(x:number,z:number)=>{
        const at=route.project(x,z,w.from,120),s=at.chainage;
        return at.lateral<0&&route.hasOppositeCarriageway(s)?highwaySide(route,s,-1).height:at.sample.y;
      };
      buildWalls(route,w.from,w.from+2,mesh,flat);
      expect(mesh.indices.length,`${id}/${w.id} flat ground`).toBe(0);
      buildWalls(route,w.from,w.from+2,mesh,(x,z)=>flat(x,z)+(w.above?6:-6));
      if(mesh.indices.length)built++;
    }
    // Hope alone retains the original >10 nonvacuity guarantee,
    // without depending on the ordering of independent route tests.
    if(id==='nrn-bc-hope-offline-v1')expect(built).toBeGreaterThan(10);
    console.log({id,records:records.length,built});
  },30000);
});
