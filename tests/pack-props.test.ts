import {expect,it} from 'vitest';
import {tippedHeight} from '../src/app/scene-body';
it('supports a post',()=>expect(tippedHeight(2,.1,0)).toBe(2));
it('rests on the side',()=>expect(tippedHeight(2,.1,Math.PI/2)).toBeCloseTo(.1));
