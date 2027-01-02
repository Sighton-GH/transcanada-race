import {expect,it} from 'vitest';
import {drawnTiles} from './support/ground-tiles';
import {drawnWater} from '../scripts/audit-surfaces';
import {SurfaceSampler} from '../src/world/surface-sampler';

it('draws native dry Cape Horn land, not false water, and genuine Fraser water on actual streamed tiles',async()=>{
 const {race,tiles}=await drawnTiles([[43697,45350]]),section=race.sections[0]!.world.route;
 const tr=section.frame.transformTo(race.route.frame),sheets=tiles.flatMap(t=>t.ground?.inland?[{anchor:t.anchor,water:new SurfaceSampler([drawnWater(t.ground.inland)],32)}]:[]);
 const ground=tiles.flatMap(t=>t.ground?[{anchor:t.anchor,ground:new SurfaceSampler([t.ground],32)}]:[]);
 const sample=(x:number,z:number,at:number)=>{const p=section.sample(at),q=tr.point({x,y:p.y,z});return {
   hasGround:ground.some(t=>t.ground.sampleHeight(q.x-t.anchor.x,q.z-t.anchor.z)!==undefined),
   wet:sheets.some(t=>t.water.sampleHeight(q.x-t.anchor.x,q.z-t.anchor.z)!==undefined),
 };};
 // Actual dry industrial/rail/road source probes from the camera-oriented
 // regression grid. Keep these away from genuine narrow channels and banks.
 for(const [x,z] of [[32096.743,-15872.011],[32076.743,-15906.653],[32046.743,-15958.614],[31971.743,-16088.518],[32746.3,-16247],[32696.3,-16333.6],[32926.2,-16235.4]]){
  const q=sample(x,z,43697);expect(q.hasGround,`${x},${z} ground`).toBe(true);expect(q.wet,`${x},${z} water`).toBe(false);
 }
 // Actual source river channel below Port Mann and adjacent navigation area.
 for(const [x,z] of [[33418.517,-16884.183],[33318.517,-16884.183],[33518.517,-16884.183],[33418.517,-16984.183],[33418.517,-16784.183]]){
  const q=sample(x,z,45350);expect(q.hasGround,`${x},${z} bed`).toBe(true);expect(q.wet,`${x},${z} channel`).toBe(true);
 }
},180000);
