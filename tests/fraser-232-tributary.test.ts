import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {drawnWater,hangingWater} from '../scripts/audit-surfaces';
import {fraser232Survey} from '../src/world/fraser-232-tributary';

const source=[
 {lat:49.83551122817312,lon:-121.43935435656356,height:143.79256697185338},
 {lat:49.835520818873356,lon:-121.43936221278399,height:143.77903696801513},
 {lat:49.83550046683963,lon:-121.43935127745605,height:144.19150144327432}
];
it('keeps the source-mapped tributary and its bank near the native HRDEM survey without a suspended water edge',async()=>{
 const {race,tiles}=await drawnTiles([[231900,233000]]),tile=tiles.find(t=>t.id==='hwy1-hope-cache-creek-027')!,g=tile.ground!;
 expect(g.inland).toBeDefined();const terrain=new SurfaceSampler([g],24),sheet=drawnWater(g.inland!),water=new SurfaceSampler([sheet],24);
 for(const s of source){
  const q=race.route.frame.toLocal(s),x=q.x-tile.anchor.x,z=q.z-tile.anchor.z,y=terrain.sampleHeight(x,z);
  expect(y).toBeDefined();const actual=race.route.frame.toGlobal({...q,y:y!+tile.anchor.y}).height;
  if(process.env.TCR_AUDIT_FRASER232==='1')console.log(JSON.stringify({source:s.height,actual}));
  expect(Math.abs(actual-s.height)).toBeLessThan(6);
 }
 const q=race.route.frame.toLocal(source[0]!),x=q.x-tile.anchor.x,z=q.z-tile.anchor.z;
 let wet=false;for(let dx=-6;dx<=6;dx+=.5)for(let dz=-6;dz<=6;dz+=.5)if(water.sampleHeight(x+dx,z+dz)!==undefined)wet=true;
 expect(wet).toBe(true);
 expect(hangingWater(g,sheet).count).toBe(0);
 const sec=race.sections.find(s=>s.world.route.id==='hwy1-hope-cache-creek-dev-v1')!,frame=sec.world.route.frame;
 const f=frame.toLocal(source[0]!),survey=fraser232Survey(frame.origin);
 const height=survey.ground(f.x,f.z,f.y+40);
 expect(Math.abs(height-f.y)).toBeLessThan(3);
 expect(survey.excavation(f.x,f.z,f.y,40)).toBeLessThan(6);
 expect(survey.ground(f.x+200,f.z+200,f.y+40)).toBe(f.y+40);
 expect(survey.excavation(f.x+200,f.z+200,f.y,40)).toBe(40);
},120000)
