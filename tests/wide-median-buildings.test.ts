import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import { WorldRoute, prepareHopeCorridor, easeCorridor, type RoutePackage } from '../src/world/route';
import { OsmRoadside, type OsmRoadsideData } from '../src/world/osm-roadside';
import { HOPE_HIGHWAY_1_OSM_ROADSIDE } from '../src/world/generated/hope-highway-1-osm-roadside';
import {footprintOf,placeTileBuildings} from '../src/world/roadside-buildings';
import {westboundAt} from '../src/world/westbound';
import type {SurfaceSampler} from '../src/world/surface-sampler';

const data=JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json','utf8')) as RoutePackage,source=new WorldRoute(structuredClone(data));
prepareHopeCorridor(data);easeCorridor(data);
const route=new WorldRoute(data,source);
const raw=JSON.parse(readFileSync('assets/geodata/hope-drive'+HOPE_HIGHWAY_1_OSM_ROADSIDE.asset!.url,'utf8')) as OsmRoadsideData;
const flat={sample:()=>({height:0})} as unknown as SurfaceSampler;
const anchor={x:0,y:0,z:0};

describe('building clearance at actual separated carriageways',()=>{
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
