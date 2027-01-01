import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {westboundAt} from '../src/world/westbound';
import {carriagewayLayout} from '../src/world/carriageway';

it('G02/G03 streams continuous supported east and west lanes across the remapped North Vancouver corridor',async()=>{
 const {race,tiles}=await drawnTiles([[20850,21150]]);
 const road=tiles.flatMap(t=>t.surfaces.filter(s=>s.kind==='road').map(s=>({anchor:t.anchor,sampler:new SurfaceSampler([s],16)})));
 expect(road.length).toBeGreaterThan(0);
 let checked=0; const misses:unknown[]=[];
 for(let station=20875;station<=21125;station+=25){
  const e=race.route.sample(station),w=westboundAt(race.route,station)!;
  for(const [p,sign] of [[e,1],[w,-1]] as const){
   for(const lateral of carriagewayLayout(p.width).laneCentresM){
    const off=sign*lateral,x=p.x+Math.cos(p.heading)*off,z=p.z-Math.sin(p.heading)*off;
    const found=road.flatMap(r=>{const y=r.sampler.sampleHeight(x-r.anchor.x,z-r.anchor.z);return y===undefined?[]:[y+r.anchor.y];});
    // The Mountain Highway overpass crosses at about 21074 m; a higher ramp
    // roof is not proof that the main lane below is missing.
    const own=road.some(r=>r.sampler.sampleHeight(x-r.anchor.x,z-r.anchor.z,p.y-r.anchor.y-.65,p.y-r.anchor.y+.65)!==undefined);
    if(!own)misses.push({station,sign,lateral,p:{x,y:p.y,z},found,delta:found.map(y=>y-p.y)});checked++;
   }
  }
 }
 console.log(JSON.stringify({checked,misses}));expect(misses).toEqual([]);expect(checked).toBeGreaterThanOrEqual(44);
},180_000);
