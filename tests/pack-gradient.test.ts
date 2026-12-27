import {expect,it} from 'vitest';
import {bendWindow,trafficPreview} from '../src/ai/far-traffic';
import type {WorldRoute} from '../src/world/route';
it('shares readers and recomputes grade after a circular cache wraps',()=>{
 const route={sample:(s:number)=>({chainage:s,grade:s*s/1e8,heading:0})} as unknown as WorldRoute;
 const w=bendWindow(route,1);
 expect(trafficPreview(route,1)).toBe(trafficPreview(route,1));
 for(const s of [10,8202,10])expect(w.vertical(s)).toBeCloseTo(2*s/1e8,10);
});
