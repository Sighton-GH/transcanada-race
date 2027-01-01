/** How hard a driver plans to slow for a wreck, in the weather it is actually driving in (src/ai/chain.ts). */
import {describe,expect,it} from 'vitest';
import {queueDecel,queueLook} from '../src/ai/chain';

const dry={temperatureC:18,wetness:0,kind:'clear',intensity:0} as const;
const rain={temperatureC:12,wetness:1,kind:'rain',intensity:1} as const;
const snow={temperatureC:-6,wetness:0,kind:'snow',intensity:1} as const;
const ice={temperatureC:-2,wetness:.5,kind:'rain',intensity:.5} as const;

describe('a driver plans to stop on the road it has',()=>{
 it('plans a dry road at full braking, and takes the tyres the weather leaves it',()=>{
  expect(queueDecel(false,dry)).toBeCloseTo(5.4,6);
  expect(queueDecel(true,dry)).toBeCloseTo(3.1,6);
  // Rain leaves 65% of the grip, snow 30%: the plan follows the tyres, as the physics does.
  expect(queueDecel(false,rain)).toBeCloseTo(5.4*.65,6);
  expect(queueDecel(false,snow)).toBeCloseTo(5.4*.3,6);
  // Ice is still the worst of it: a wet road below freezing brakes on the ice figure, not on the wet one.
  expect(queueDecel(false,ice)).toBeCloseTo(5.4*.32,6);
  expect(queueDecel(false,snow)).toBeLessThan(queueDecel(false,rain));
 });
 it('slows sooner for the same wreck in snow than on a dry road',()=>{
  const route={length:9000,sample:(z:number)=>({x:0,z,heading:0,grade:0})} as never;
  const car=(id:string,progressM:number,speedMps:number)=>({id,progressM,laneOffsetM:5.3,direction:1,targetSpeedMps:30,initialTargetSpeedMps:30,vehicle:{speedMps,definitionId:'traffic-sedan',position:{x:5.3,y:0,z:progressM}}});
  const pace=(weather:object)=>{
   const me=car('traffic-1',1000,25),wreck={...car('traffic-2',1060,0),incident:{time:0}};
   queueLook(me as never,[me,wreck] as never,route,weather as never,5);return me.targetSpeedMps;
  };
  const onDry=pace(dry),onSnow=pace(snow);
  expect(onDry).toBeGreaterThan(12);
  expect(onSnow).toBeLessThan(onDry*.75);
 });
});
