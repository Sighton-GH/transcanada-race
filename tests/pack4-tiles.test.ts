import {it,expect} from 'vitest';
import {cacheKey} from '../src/app/tile-workshop-cache';
import {TileTimer} from '../src/app/tile-workshop-timing';
import {owner} from '../src/app/tile-workshop-pool';
it('accumulates repeated phases',()=>{
 let t=0;const timer=new TileTimer(()=>t++);
 timer.mark('read');timer.mark('read');expect(timer.times.read).toBe(2);
});
it('separates route revisions',()=>expect(cacheKey('1',20)).not.toBe(cacheKey('1',30)));
it('distributes neighbouring tiles',()=>expect(owner('t1')).not.toBe(owner('t2')));
