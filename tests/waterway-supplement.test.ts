import {expect,it} from 'vitest';
import {LAND} from '../src/world/land-classes';
// @ts-expect-error Pinned offline land data compiler.
import {supplementWaterways} from '../scripts/surroundings/waterway-supplements.mjs';
// @ts-expect-error Offline source packing.
import {packPoints} from '../scripts/surroundings/land-common.mjs';

it('adds only missing mapped channel segments, preserves existing water and is idempotent',()=>{
 const route={id:'fixture',frame:{origin:{height:0},toLocal:({lat,lon}:{lat:number;lon:number})=>({x:lon*100,z:lat*100})}};
 const existing: [number,number[]]=[4,packPoints([[40,100],[60,100]],0,0)];
 const outline=packPoints([[95,90],[125,90],[125,110],[95,110],[95,90]],0,0);
 const cells={'0,0':{i:0,j:0,land:[[LAND.water,[outline]]],rivers:[existing]}};
 const record={routeId:'fixture',wayId:123,name:'fixture',tags:{waterway:'river'},halfWidthM:4,widthEvidence:'modelled',points:[[1,1,.1],[2,1,1.6]]};
 const original=structuredClone(cells);
 const changes=supplementWaterways(route,cells,[record]);
 expect(changes.length).toBe(1);expect(cells['0,0'].rivers.length).toBeGreaterThan(1);
 expect(cells['0,0'].land).toEqual(original['0,0'].land);expect(cells['0,0'].rivers[0]).toEqual(existing);
 for(const extra of cells['0,0'].rivers.slice(1))expect(extra[0]).toBe(40);
 const once=structuredClone(cells);expect(supplementWaterways(route,cells,[record])).toEqual([]);expect(cells).toEqual(once);
});
