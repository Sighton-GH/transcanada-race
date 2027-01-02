import {expect,it} from 'vitest';
import {EyeAdaptation} from '../src/render/look/exposure';

it('uses recorded elapsed time for tunnel exposure even while the live race is paused',()=>{
 const eye=new EyeAdaptation();expect(eye.stepFrame(1,0,true,true)).toBe(1);
 const first=eye.stepFrame(4,.1,true,true);expect(first).toBeGreaterThan(1);expect(first).toBeLessThan(2);
 const later=eye.stepFrame(4,.1,true,true);expect(later).toBeGreaterThan(first);expect(later).toBeLessThan(4);
 expect(eye.stepFrame(4,0,true,true)).toBe(later);
});

it('preserves the paused live preview and resets camera exposure on replay seeks',()=>{
 const eye=new EyeAdaptation();eye.stepFrame(1,0,false,false);expect(eye.stepFrame(4,.1,true,false)).toBe(4);
 expect(eye.stepFrame(1,-.1,true,true)).toBe(1);expect(eye.stepFrame(4,3,true,true)).toBe(4);
 const moving=eye.stepFrame(1,.1,false,false);expect(moving).toBeGreaterThan(1);expect(moving).toBeLessThan(4);
});
