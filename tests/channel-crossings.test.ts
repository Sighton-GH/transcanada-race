import {it,expect,vi} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {tileCoverage} from '../src/world/water-outline';
vi.stubEnv('VITE_WATER_AUDIT','1');
// The share of the mapped water, asked every 2 m, that lies under drawn water, as the map check asks it. Not the size of the sheet:
// water that spilled past its shore would make up for a creek that is missing.
for(const [km,share] of [[172,.98],[222.75,.96],[655.6,.98],[399.6,.98],[314.85,.96],[805.2,.96],[131.5,.69],[723,.68]] as const)it('covers mapped river at '+km,async()=>{
 const s=km*1000,{tiles}=await drawnTiles([[s-80,s+80]]);
 let mapped=0,drawn=0;
 for(const tile of tiles.filter(t=>t.interval[0]<=s+80&&t.interval[1]>=s-80)){
  const count=tileCoverage.get(tile.id);
  mapped+=count?.mapped??0;drawn+=count?.drawn??0;
 }
 expect(mapped).toBeGreaterThan(1000);
 expect(drawn/mapped).toBeGreaterThanOrEqual(share);
},120000);
