import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
// @ts-expect-error Offline compiler.
import {compile,output} from '../scripts/river-structures.mjs';
import {rivers} from '../src/world/generated/river-structures';
import {mappedCommonBridgeAt} from '../src/world/common-bridge-overrides';
import {mappedDeckSides} from '../src/world/directional-bridges';
import {expansionStations} from '../src/render/look/bridge-joints';
import {raceWorld,drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
const id='hwy1-revelstoke-golden-dev-v1';
it('uses the documented 185m Quartz Creek deck, not the longer raw tagged approach',async()=>{
 expect(readFileSync(output,'utf8')).toBe(compile());
 const d=rivers[id]!.find(q=>q.name==='Quartz Creek')!;expect(d.to-d.from).toBeCloseTo(185,8);expect(d.replaceRaw).toBeDefined();
 const world=await raceWorld(),section=world.sections.find(s=>s.world.route.id===id)!;
 for(const [route,offset] of [[section.world.route,0],[world.route,section.offsetM]] as const){
  const a=d.from+offset,b=d.to+offset;
  expect(route.sample(a-.1).structure).toBe('road');expect(route.sample(a+.1).structure).toBe('bridge');expect(route.sample(b-.1).structure).toBe('bridge');expect(route.sample(b+.1).structure).toBe('road');
  expect(mappedDeckSides(route,(a+b)/2)).toBeUndefined();expect(mappedCommonBridgeAt(route,(a+b)/2)).toBe(true);
  expect(route.bridgeBoundaryStations(a-5,b+5)).toEqual([a,b]);
  expect(expansionStations(route,(a+b)/2).sort((x,y)=>x-y)).toEqual([a,b]);
  expect(mappedCommonBridgeAt(route,d.replaceRaw![1]+offset+.1)).toBeUndefined();
 }
},90000);
it('streams a real Quartz Creek valley under the bridge and foundations beyond both approaches',async()=>{
 const world=await raceWorld(),section=world.sections.find(s=>s.world.route.id===id)!,d=rivers[id]!.find(q=>q.name==='Quartz Creek')!,a=section.offsetM+d.from,b=section.offsetM+d.to;
 const {race,tiles}=await drawnTiles([[a-40,b+50]]);const route=race.route;
 const surfaces=(kind:string)=>tiles.flatMap(t=>t.surfaces.filter(q=>q.kind===kind).map(q=>({positions:Float64Array.from(q.positions,(v,i)=>v+(i%3===0?t.anchor.x:i%3===1?t.anchor.y:t.anchor.z)),indices:q.indices})));
 const ground=new SurfaceSampler(surfaces('terrain'),16),road=new SurfaceSampler(surfaces('road'),8);
 let deepest=0,checked=0;
 for(let s=a+1;s<b-1;s+=4){const p=route.sample(s),g=ground.sampleHeight(p.x,p.z),deck=road.sampleHeight(p.x,p.z);expect(g).toBeDefined();expect(deck).toBeDefined();expect(deck!-g!).toBeGreaterThan(0);deepest=Math.max(deepest,deck!-g!);checked++;}
 expect(checked).toBeGreaterThan(40);expect(deepest).toBeGreaterThan(25);
 // Formerly exposed deck tail should be supported on ground rather than
 // an invented additional bridge. Ground is allowed just below pavement.
 for(const s of [a-10,b+10,b+25]){const p=route.sample(s),g=ground.sampleHeight(p.x,p.z),deck=road.sampleHeight(p.x,p.z);expect(g).toBeDefined();expect(deck).toBeDefined();expect(deck!-g!).toBeGreaterThan(-.01);expect(deck!-g!).toBeLessThan(1);}
},120000);
