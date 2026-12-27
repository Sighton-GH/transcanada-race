import {expect,it} from 'vitest';
import {tippedHeight} from '../src/app/scene-body';
it('supports a post',()=>expect(tippedHeight(2,.1,0)).toBe(2));
it('rests on the side',()=>expect(tippedHeight(2,.1,Math.PI/2)).toBeCloseTo(.1));
import {hingeSpeed} from '../src/app/tree-landing';
it('lets shorter posts rotate faster',()=>expect(hingeSpeed(.6,1,3,.01)).toBeGreaterThan(hingeSpeed(.6,1,12,.01)));
it('accounts for both axes halfway through tipping',()=>expect(tippedHeight(2,.2,Math.PI/4)).toBeCloseTo(2.2/Math.SQRT2));
