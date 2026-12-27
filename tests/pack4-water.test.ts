import {it,expect} from 'vitest';
import {insideWater,coverage} from '../src/world/water-outline';
import {selectPack4} from '../src/trials/pack-4';
import {drawnTiles,raceWorld} from './support/ground-tiles';
it('keeps islands dry',()=>{
  const e=new Float64Array([0,0,0,9,9,0,9,9,3,3,3,6,6,3,6,6]);
  expect(insideWater(e,4,4)).toBe(false);
  expect(insideWater(e,2,4)).toBe(true);
});
it('selects bank insertion',()=>expect(selectPack4('?try=water:c').water).toBe('c'));
it.runIf(!!import.meta.env.VITE_WATER_AUDIT)('measures each leg at two metre spacing',async()=>{
  const race=await raceWorld();
  for(const s of race.sections){
    coverage.clear();
    for(let m=s.startM;m<s.endM;m+=8000)await drawnTiles([[m,Math.min(s.endM,m+8000)]]);
    const result=coverage.get(s.world.route.id)!;
    console.info(s.world.route.id,result,result.drawn/Math.max(1,result.mapped));
    expect(result.drawn).toBeGreaterThanOrEqual(.97*result.mapped);
  }
},3600000);
