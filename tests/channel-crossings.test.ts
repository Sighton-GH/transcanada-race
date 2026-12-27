import {it,expect} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {sheetArea} from '../src/world/channel';
import {waterAudit} from '../src/app/inland-water';
waterAudit.on=true;
// The share of the mapped water, asked every 3 m, that lies under drawn water. The aim is .97: the sheet is still cut from the ground's corners.
for(const [km,share] of [[172,.94],[222.75,.68],[655.6,.91],[399.6,.92],[314.85,.84],[805.2,.6],[131.5,.66],[723,.5]] as const)it('covers mapped river at '+km,async()=>{
 const s=km*1000,{tiles}=await drawnTiles([[s-80,s+80]]);
 const ground=tiles.filter(t=>t.interval[0]<=s+80&&t.interval[1]>=s-80).map(t=>t.ground);
 const mapped=ground.reduce((a,g)=>a+(g?.mappedWaterM2??0),0);
 const drawn=ground.reduce((a,g)=>a+(g?.inland?sheetArea(g.inland.positions,g.inland.indices):0),0);
 expect(mapped).toBeGreaterThan(0);
 expect(drawn).toBeGreaterThanOrEqual(mapped*share);
},120000);
