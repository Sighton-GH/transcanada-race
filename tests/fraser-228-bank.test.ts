import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {drawnWater,hangingWater} from '../scripts/audit-surfaces';
import {LocalFrame} from '../src/world/geodesy';
import {fraser228BankSampler} from '../src/world/fraser-west-bank-sampler';
import source from '../assets/geodata/fraser-228-bank/source.json';

it('restores both native far-bank clusters while keeping their source-mapped water',async()=>{
 const {race,tiles}=await drawnTiles([[228000,229000]]);
 for(const [id,maxMeanError] of [['hwy1-hope-cache-creek-025',10],['hwy1-hope-cache-creek-026',3]] as const){
  const tile=tiles.find(t=>t.id===id)!;expect(tile).toBeDefined();const g=tile.ground!;
  expect(g.inland).toBeDefined();const land=new SurfaceSampler([g],24),sheet=drawnWater(g.inland!),water=new SurfaceSampler([sheet],24);
  const probes=source.comparison.filter(s=>s.tile===id),errors:number[]=[];
  expect(probes.length).toBeGreaterThan(8);
  for(const s of probes){
   const p=race.route.frame.toLocal({...s.source,height:s.nativeEllipsoid}),x=p.x-tile.anchor.x,z=p.z-tile.anchor.z,y=land.sampleHeight(x,z);
   expect(y).toBeDefined();const actual=race.route.frame.toGlobal({...p,y:y!+tile.anchor.y}).height;
   errors.push(Math.abs(actual-s.nativeEllipsoid));
   // The native survey repairs the bank, not the mapped stream outline.
   let wet=false;for(let dx=-5;dx<=5;dx++)for(let dz=-5;dz<=5;dz++)if(water.sampleHeight(x+dx,z+dz)!==undefined)wet=true;
   expect(wet).toBe(true);
  }
  expect(errors.reduce((a,b)=>a+b,0)/errors.length).toBeLessThan(maxMeanError);
  expect(hangingWater(g,sheet).count).toBe(0);
 }
},120000);

it('uses the bounded correction only on the relevant source route, fading to existing terrain outside its crop',()=>{
 const s=source.comparison.find(s=>s.tile.endsWith('026'))!,origin={...s.source,height:s.nativeEllipsoid},frame=new LocalFrame(origin);
 const sampler=fraser228BankSampler('hwy1-hope-cache-creek-dev-v1',origin)!;
 expect(Math.abs(sampler(0,0,60))).toBeLessThan(4);
 const outside=frame.toLocal({...origin,lat:origin.lat+.02});
 expect(sampler(outside.x,outside.z,60)).toBe(60);
 expect(fraser228BankSampler('other',origin)).toBeUndefined();
});
