import {it,expect} from 'vitest';
import {insideWater,coverage} from '../src/world/water-outline';
import {drawnTiles,raceWorld} from './support/ground-tiles';
it('keeps islands dry',()=>{
  const e=new Float64Array([0,0,0,9,9,0,9,9,3,3,3,6,6,3,6,6]);
  expect(insideWater(e,4,4)).toBe(false);
  expect(insideWater(e,2,4)).toBe(true);
});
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
import {SurfaceSampler} from '../src/world/surface-sampler';
it.each([151_790, 259_284])('G16: creeks have one level where two road pieces meet, at %i m', async at => {
  const {tiles}=await drawnTiles([[at-20,at+20]]),[a,b]=tiles.filter(t=>t.interval[0]<at+20&&t.interval[1]>at-20);let shared=0,worst=0;
  for(const [own,next] of [[a!,b!],[b!,a!]] as const){
    const p=own.ground!.inland!.positions,water=new SurfaceSampler([next.ground!.inland!],16);
    for(let i=0;i<p.length;i+=3){
      const y=water.sampleHeight(p[i]!+own.anchor.x-next.anchor.x,p[i+2]!+own.anchor.z-next.anchor.z);
      if(y!==undefined){shared++;worst=Math.max(worst,Math.abs(y+next.anchor.y-p[i+1]!-own.anchor.y));}
    }
  }
  expect(shared).toBeGreaterThan(0);expect(worst).toBeLessThan(.6);
},60_000);
it('G16: a lake on the hillside above the road is not the river in the gorge', async () => {
  const {race,tiles}=await drawnTiles([[174_850,174_860]]),{ground,anchor}=tiles.find(t=>t.interval[0]<174_860&&t.interval[1]>174_850)!;
  const p=ground!.inland!.positions;let asked=0;
  for(let i=0;i<p.length;i+=3){
    const at=race.route.project(p[i]!+anchor.x,p[i+2]!+anchor.z,174_850,400);
    if(Math.abs(at.chainage-174_850)>150||at.lateral<25||at.lateral>110)continue;
    asked++;expect(p[i+1]!+anchor.y-at.sample.y).toBeGreaterThan(-45);
  }
  expect(asked).toBeGreaterThan(20);
},60_000);
