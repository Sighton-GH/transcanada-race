import {it,expect} from 'vitest';
import {profileFaults} from '../src/world/link-profile';
import {lowChannel} from '../src/world/channel';
import {tunnelSpans} from '../src/world/tunnel-lining';
import {regionAt} from '../src/world/land-classes';
/** Synthetic ten kilometres, with the origin and crossing away from Highway 1. */
const points=Array.from({length:2001},(_,i)=>{
  const s=i*5;
  return {chainage:s,u:s,x:s,z:0,y:20+Math.max(0,Math.min(120,(s-7200)*.08)),
    structure:s>=2200&&s<2260?'bridge':s>=3300&&s<3900?'tunnel':'road'};
});
const route={id:'fictional-birch',points,undivided:true,undividedAt:()=>true,river:[{x:2230,z:-90,y:8},{x:2230,z:90,y:7}],
  junction:[{x:5000,z:-160},{x:5000,z:0},{x:5000,z:200}],
  town:Array.from({length:16},(_,i)=>({x:5040+i*22,z:35}))};
it('preserves tunnel and water separation',()=>{
 expect(tunnelSpans(route).length).toBeGreaterThan(0);
 expect(Math.max(...lowChannel(route.river.map(p=>p.y)))).toBeLessThan(points[446].y);
});
it('finds the hill break after town',()=>{
 expect(route.junction[1].x).toBeLessThan(route.town[0].x);
 expect(profileFaults(points).length).toBeGreaterThan(0);
 expect(points.at(-1)?.u).toBe(10000);
});
it('retains the original first and last regions',()=>{
 expect(regionAt(0)).toBe('north-shore');
 expect(regionAt(943900)).toBe('rockies');
});
import {isMain} from '../scripts/road-links/compile';
it('selects a different signed highway without inheriting provincial aliases',()=>{
 expect(isMain({highway:'primary',ref:'FC 42;R9'},['FC 42'])).toBe(true);
 expect(isMain({highway:'primary',ref:'BC 1'},['FC 42'])).toBe(false);
 expect(isMain({highway:'motorway',ref:'TCH 1'})).toBe(true);
});
import birch from '../tools/legs/birch.json';
import {syntheticLeg} from '../scripts/synthetic-leg.mjs';
import {gunzipSync} from 'node:zlib';
import {parseNationalManifest,parseNationalTile,assertNationalSeam} from '../src/world/national-data';
import {validateRoute,validateWorldManifest} from '../src/world/route';
it('loads the alternate route through the package and seam validators',()=>{
 const files=syntheticLeg(birch),world=birch.legs[0]!.world;
 const read=(p:string)=>JSON.parse(files.get(world+'/'+p)!.toString());
 validateWorldManifest(read('route-manifest.json'));
 validateRoute(read('route.json'));
 const manifest=parseNationalManifest(read('stream-pilot/manifest.json'));
 expect(manifest.canonicalLengthMetres).toBe(10000);
 let previous;
 for(const d of manifest.tiles){
   const t=parseNationalTile(JSON.parse(gunzipSync(files.get(world+'/'+d.path.slice(6))!).toString()),d,manifest);
   if(previous)assertNationalSeam(previous,t);
   previous=t;
 }
 const map=JSON.parse(files.get(birch.generator.extract)!.toString()).groups;
 expect(map.water.length*map.streets.length*map.buildings.length).toBeGreaterThan(0);
});
import {differences} from '../scripts/route-parity.mjs';
it('reports changed, added and missing packages independently',()=>{
 expect(differences({a:'1',b:'2',c:'3'},{a:'1',b:'1',d:'4'})).toEqual(['b','c','d']);
});
import {SPECS,otherWater} from '../src/world/generated/active-inventory';
import {waterCrossingsFor} from '../src/world/water-crossings';
import {stationsForRoute} from '../src/world/fuel-stations';
it('selects inventories by route without inheriting stops or crossings',()=>{
 for(const [id,water] of Object.entries(otherWater))expect(waterCrossingsFor(id)).toEqual(water);
 for(const data of SPECS)expect(stationsForRoute(data.routeId)).toEqual(data.stations);
 expect(stationsForRoute('unlisted-route')).toEqual([]);
 expect(waterCrossingsFor('unlisted-route')).toEqual([]);
});
import {ROUTE_SCENERY,HWY1_LEG_VEGETATION,KM_ANCHORS,defaultSpeed} from '../src/world/generated/active-inventory';
import {chainageOfKm,postedSpeedAt} from '../src/world/road-signs';
it('indexes route inventories and maps every declared distance anchor',()=>{
 for(const group of [ROUTE_SCENERY,HWY1_LEG_VEGETATION])
   for(const [id,data] of Object.entries(group))expect(data.routeId).toBe(id);
 for(const [km,s] of KM_ANCHORS)expect(chainageOfKm(km)).toBeCloseTo(s);
 expect(postedSpeedAt('outside-corridor',10)).toBe(defaultSpeed);
});
