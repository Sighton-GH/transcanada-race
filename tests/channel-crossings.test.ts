import {it,expect} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {sheetArea} from '../src/world/channel';
for(const km of [172,222.75,655.6,399.6,314.85,805.2])it('covers mapped river at '+km,async()=>{
 const s=km*1000,{tiles}=await drawnTiles([[s-80,s+80]]);
 const ground=tiles.filter(t=>t.interval[0]<=s+80&&t.interval[1]>=s-80).map(t=>t.ground);
 const mapped=ground.reduce((a,g)=>a+(g?.mappedWaterM2??0),0);
 const drawn=ground.reduce((a,g)=>a+(g?.inland?sheetArea(g.inland.positions,g.inland.indices):0),0);
 expect(mapped).toBeGreaterThan(0);
 expect(drawn).toBeGreaterThanOrEqual(mapped*.97);
},120000);
