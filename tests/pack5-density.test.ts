import {expect,it} from 'vitest';
import {reachable} from '../src/ai/far-traffic';
import {pick} from '../src/trials/pack-5';
it.each([40,110,200,330])('wakes oncoming traffic at %d',speed=>{
 const v=speed/3.6+25;
 expect(reachable(3*v,v)).toBe(true);
 expect(reachable(-3*v,v)).toBe(false);
});
it('isolates trial names',()=>expect(pick('dense',{now:'',a:''},'now','other:a,dense:z')).toBe('now'));
