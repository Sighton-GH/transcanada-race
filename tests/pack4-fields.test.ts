import {it,expect} from 'vitest';
import {longAxis,pivot,rowInside,forestGap} from '../src/world/field-layout';
it('stops at an internal ditch',()=>expect(rowInside(0,0,20,0,x=>x<6||x>9)).toBe(false));
it('chooses the long side',()=>expect(longAxis(new Float64Array([0,0,2,0,2,0,2,8]),0)).toBeCloseTo(Math.PI/2));
it('keeps field corners dry',()=>expect(pivot(1,1,0,0,200,200)).toBe(0));
it('opens steep alpine washes',()=>expect(forestGap('rockies',1,1,1200,.6,.9)).toBe(1));
