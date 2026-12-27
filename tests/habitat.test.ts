import {it,expect} from 'vitest';
import {habitat} from '../src/world/habitat';
it('keeps sage out of wet banks',()=>expect(habitat('dry-thompson',0,300,true).sage).toBe(false));
it('opens mountain chutes',()=>expect(habitat('rockies',.7,1700,false).scree).toBe(true));
import {gullyDepth} from '../src/world/habitat';
it('preserves level meadows',()=>expect(gullyDepth('dry-thompson',0,0,0)).toBe(0));
it('cuts steeper dry loess more deeply than coastal banks',()=>expect(gullyDepth('dry-thompson',0,0,.8)).toBeGreaterThan(gullyDepth('metro',0,0,.8)));
import {shelter,contourOffset} from '../src/world/habitat';
it('favours sheltered north faces',()=>expect(shelter(0,0,.6,false)).toBeGreaterThan(shelter(0,0,-.6,false)));
it('runs the long axis along the contour',()=>{
 const [x,z]=contourOffset(.3,.4,3,0);
 expect(x*.3+z*.4).toBeCloseTo(0);
 expect(Math.hypot(x,z)).toBeCloseTo(3);
});
