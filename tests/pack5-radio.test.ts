import {it,expect} from 'vitest';
import type {CampaignState} from '../src/race/types';
import {aheadAlert} from '../src/ai/dispatch';
it.each([40,110,200,330])('announces a live strip at %d',speed=>{
 const c={progressM:50,worldActors:{strip:{station:320},ground:[]}} as unknown as CampaignState;
 expect(aheadAlert(c,speed/3.6)?.gap).toBe(270);
 c.progressM=350;expect(aheadAlert(c,speed/3.6)).toBeUndefined();
});
