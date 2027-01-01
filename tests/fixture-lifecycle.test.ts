import {expect,it,vi} from 'vitest';
import {FixtureScope} from './support/fixture-lifecycle';

it('closes leftover fixtures exactly once even if a test does not explicitly dispose them',async()=>{
 const scope=new FixtureScope(),a=vi.fn(async()=>undefined),b=vi.fn(async()=>undefined);
 const first=scope.track(a);scope.track(b);
 await Promise.all([first(),first()]);await scope.close();await scope.close();
 expect(a).toHaveBeenCalledTimes(1);expect(b).toHaveBeenCalledTimes(1);
});
it('disposes all fixtures even when one cleanup fails, and reports that failure',async()=>{
 const scope=new FixtureScope(),a=vi.fn(()=>{throw Error('bad cleanup');}),b=vi.fn(async()=>undefined);scope.track(a);scope.track(b);
 await expect(scope.close()).rejects.toThrow(/Failed to dispose/);
 expect(a).toHaveBeenCalledTimes(1);expect(b).toHaveBeenCalledTimes(1);
});
