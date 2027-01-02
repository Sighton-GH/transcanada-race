import { expect,it } from 'vitest';
import { approachSurface,overpassPlans } from '../src/world/highway-structures';
import { raceWorld } from './support/ground-tiles';

it('bounds the grade of skew road decks and keeps the low abutment at full clearance',async()=>{
  let inclined=0;
  for(const {world:{route}} of (await raceWorld()).sections){
    for(const p of overpassPlans(route)){
      const a=approachSurface(p,p.r0),b=approachSurface(p,p.r1);
      expect(Math.min(a,b)).toBeCloseTo(p.topY,5);
      expect(Math.abs(b-a)).toBeLessThanOrEqual(1.50001);
      expect(Math.abs(b-a)/(p.r1-p.r0)).toBeLessThanOrEqual(.020001);
      if(Math.abs(b-a)>.01) inclined++;
    }
  }
  expect(inclined).toBeGreaterThan(0);
}, 60_000);
