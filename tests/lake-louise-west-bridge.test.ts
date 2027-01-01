import { expect,it } from 'vitest';
import { raceWorld,drawnTiles } from './support/ground-tiles';
import { mappedDeckSides } from '../src/world/directional-bridges';
import { rivers } from '../src/world/generated/river-structures';
import { westboundAt } from '../src/world/westbound';
import { carriagewayLayout } from '../src/world/carriageway';
import { SurfaceSampler } from '../src/world/surface-sampler';
// @ts-expect-error Snapshot of mapped OSM roads.
import { roads } from '../scripts/east-structures.mjs';

const name='Highway 1 · 1028559017';
it('models the twin mapped highway bridges west of Lake Louise as one authored crossing',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,route=sec.world.route;
 const found=rivers[route.id]!.filter(d=>d.name===name);
 expect(found).toHaveLength(1);
 const span=found[0]!;
 expect(span.source).toBe('OSM 1028559017/1028559015');
 expect(span.to-span.from).toBeGreaterThan(80);expect(span.to-span.from).toBeLessThan(110);
 for(const id of [1028559017,1028559015]){
  const way=roads().find((w:{id:number})=>w.id===id);
  expect(way.tags.bridge).toBe('yes');
  for(const [lat,lon] of [way.points[0],way.points.at(-1)]){
   const p=route.frame.toLocal({lat,lon,height:route.sample(span.from).height});
   const q=route.project(p.x,p.z,(span.from+span.to)/2,350);
   expect(q.distance).toBeLessThan(50);
   expect(q.chainage).toBeGreaterThan(span.from-7);expect(q.chainage).toBeLessThan(span.to+7);
  }
 }
});

it('streams pavement on both directions and keeps the earth below the corrected deck',async()=>{
 const race=await raceWorld(),sec=race.sections.at(-1)!,span=rivers[sec.world.route.id]!.find(d=>d.name===name)!;
 const from=span.from+sec.offsetM,to=span.to+sec.offsetM;
 const {tiles}=await drawnTiles([[from-25,to+25]]);
 const surfaces=tiles.flatMap(t=>t.surfaces.map(s=>({kind:s.kind,anchor:t.anchor,sampler:new SurfaceSampler([s],16)})));
 const sample=(kind:string,x:number,z:number,low:number,high:number)=>surfaces.filter(t=>t.kind===kind).some(t=>t.sampler.sampleHeight(x-t.anchor.x,z-t.anchor.z,low-t.anchor.y,high-t.anchor.y)!==undefined);
 const missed:unknown[]=[],ground:unknown[]=[],deck:unknown[]=[];let checked=0;
 for(let s=from+10;s<to-10;s+=10){
  const east=race.route.sample(s),west=westboundAt(race.route,s)!;
  expect(west).toBeDefined();
  for(const [p,sign] of [[east,1],[west,-1]] as const)for(const l of carriagewayLayout(p.width).laneCentresM){
   const lateral=sign*l,x=p.x+Math.cos(p.heading)*lateral,z=p.z-Math.sin(p.heading)*lateral;
   if(!sample('road',x,z,p.y-.7,p.y+.7))missed.push({s,lateral});
   if(sample('terrain',x,z,p.y+.15,p.y+10))ground.push({s,lateral});
   const mapped=mappedDeckSides(race.route,s);
   if((sign===1?mapped?.east:mapped?.west)&&!sample('structure',x,z,p.y-5,p.y-.6))deck.push({s,lateral});
   checked++;
  }
 }
 console.log({checked,missed,ground,deck,kinds:[...new Set(surfaces.map(x=>x.kind))]});
 expect(missed).toEqual([]);expect(ground).toEqual([]);expect(deck).toEqual([]);expect(checked).toBeGreaterThan(20);
},120000);
