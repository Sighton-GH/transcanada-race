import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import { WorldRoute, prepareHopeCorridor, easeCorridor, type RoutePackage } from '../src/world/route';
import { OsmRoadside, type OsmRoadsideData } from '../src/world/osm-roadside';
import { HOPE_HIGHWAY_1_OSM_ROADSIDE } from '../src/world/generated/hope-highway-1-osm-roadside';
import {footprintOf,placeTileBuildings} from '../src/world/roadside-buildings';
import {westboundAt} from '../src/world/westbound';
import {landBetween} from '../src/world/medians';
import type {SurfaceSampler} from '../src/world/surface-sampler';

const data=JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json','utf8')) as RoutePackage,source=new WorldRoute(structuredClone(data));
prepareHopeCorridor(data);easeCorridor(data);
const route=new WorldRoute(data,source);
const raw=JSON.parse(readFileSync('assets/geodata/hope-drive'+HOPE_HIGHWAY_1_OSM_ROADSIDE.asset!.url,'utf8')) as OsmRoadsideData;
const flat={sample:()=>({height:0})} as unknown as SurfaceSampler;
const anchor={x:0,y:0,z:0};

describe('building clearance at actual separated carriageways',()=>{
 it('keeps the real NRCan house standing on the natural land between the Herrling carriageways',()=>{
   // This source footprint is already in the shipped NRCan/OSM inventory.
   const id='n267f26b9c912',entry=raw.buildings.find(b=>b[0]===id)!;
   expect(entry).toBeDefined();
   const osm=new OsmRoadside({...raw,buildings:[entry]}),ring=footprintOf(route,osm.buildingsIn(145590,145610)[0]!);
   for(const p of ring){
     const q=route.project(p.x,p.z,145598,100), gap=landBetween(route,q.chainage,q.sample.width)!;
     expect(gap).toBeDefined();expect(-q.lateral).toBeGreaterThan(gap[0]+4);expect(-q.lateral).toBeLessThan(gap[1]-4);
   }
   const drops:Record<string,number>={};
   const placed=placeTileBuildings({route,osm,sampler:flat,anchor,interval:[145500,145700],drops});
   expect(placed.map(b=>b.id)).toEqual([id]);expect(placed[0]!.ring).toEqual(ring);
   expect(drops.pavement??0).toBe(0);
 });

 it('does not skip the road check for a fixture on the distant mapped west carriageway',()=>{
  const at=145153,west=westboundAt(route,at)!;
  expect(west).toBeDefined();
  const points=[[-4,-4],[4,-4],[4,4],[-4,4]].flatMap(([x,z])=>{const p=route.frame.toGlobal({x:west.x+x!,y:west.y,z:west.z+z!});return [p.lon,p.lat];});
  const osm=new OsmRoadside({...raw,buildings:[['synthetic-west-road',at,8,points,'house/residential/']]});
  const ring=footprintOf(route,osm.buildingsIn(at-1,at+1)[0]!);
  const centre={x:ring.reduce((n,p)=>n+p.x,0)/ring.length,z:ring.reduce((n,p)=>n+p.z,0)/ring.length};
  const near=route.project(centre.x,centre.z,at,100);
  expect(near.distance).toBeGreaterThan(126);
  expect(Math.hypot(centre.x-west.x,centre.z-west.z)).toBeLessThan(4);
  const drops:Record<string,number>={};
  expect(placeTileBuildings({route,osm,sampler:flat,anchor,interval:[at-1,at+1],drops})).toHaveLength(0);
  expect(drops.pavement).toBe(1);
 });
});

import {outline,duplicates,OutlineIndex} from '../src/world/outline.mjs';
it('reduces duplicate comparisons on real Lower Mainland building footprints without changing ownership',()=>{
  const osm=new OsmRoadside(raw),orders=osm.buildingsIn(30000,35000).map(b=>({id:b.id,outline:outline(footprintOf(route,b))}));
  expect(orders.length).toBeGreaterThan(100);
  const seen:ReturnType<typeof outline>[]=[],index=new OutlineIndex();
  let brute=0,near=0,accepted=0;
  for(const {outline:q} of orders){
    const duplicate=seen.some(p=>{brute++;return duplicates(p,q);});
    const selected=[...index.candidates(q)].some(p=>{near++;return duplicates(p,q);});
    expect(selected).toBe(duplicate);
    if(!duplicate){seen.push(q);index.add(q);accepted++;}
  }
  expect(accepted).toBeGreaterThan(100);
  expect(near).toBeLessThan(brute*.2);
});
